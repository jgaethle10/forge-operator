#!/usr/bin/env python3
"""Read-only bounded cell preview of captured Ecology workbooks. Not validated observations."""
import hashlib
import io
import json
import os
import pathlib
import posixpath
import re
import stat
import sys
import zipfile
import xml.etree.ElementTree as ET

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
PKG = "{http://schemas.openxmlformats.org/package/2006/relationships}"
LIMIT = 32 * 1024 * 1024
KEY = "wa-county-disposal-1994-2024"

SHEET_NAMES = {
    KEY: {"Disposal Trends Summary", "2024", "2023", "2020", "2018"},
    "wa-generation-recovery-2024": {"1-Waste Gen Recovery Data", "3-Info-Notes"},
    "wa-material-sector-2024": {"Trend Summary", "Separated non-org 2024", "Commingled non-org 2024", "Organics 2024"},
    "wa-facility-disposal-2024": {"2024", "Notes"},
}
MATERIAL_PATTERN = r"plastic|polymer|rubber|tire|wood|yard debris|food waste|organic|biomass|construction|demolition|concrete|asphalt|metal|glass|yakima|confidential|suppressed"

def preview(directory, digest, source_key=KEY):
    if source_key not in SHEET_NAMES:
        raise ValueError("source not allowlisted")
    if not re.fullmatch(r"[a-f0-9]{64}", digest):
        raise ValueError("invalid digest")
    root = pathlib.Path(directory)
    s = root.lstat()
    if not root.is_absolute() or root.resolve() != root or not stat.S_ISDIR(s.st_mode) or s.st_uid != os.getuid() or s.st_mode & 0o077:
        raise ValueError("private directory required")
    with os.fdopen(os.open(root / (source_key + "-" + digest + ".xlsx"), os.O_RDONLY | os.O_NOFOLLOW), "rb") as f:
        s = os.fstat(f.fileno())
        if not stat.S_ISREG(s.st_mode) or s.st_uid != os.getuid() or s.st_mode & 0o077 or s.st_size > LIMIT:
            raise ValueError("unsafe workbook")
        raw = f.read(LIMIT + 1)
    if len(raw) > LIMIT or hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError("digest mismatch")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        entries = z.infolist()
        if len(entries) > 5000 or len({x.filename for x in entries}) != len(entries) or sum(x.file_size for x in entries) > 128 * 1024 * 1024:
            raise ValueError("archive inventory limit")
        def xml(name):
            if z.getinfo(name).file_size > 16 * 1024 * 1024:
                raise ValueError("XML part limit")
            b = z.read(name)
            if b"<!DOCTYPE" in b.upper() or b"<!ENTITY" in b.upper() or b"\x00" in b:
                raise ValueError("unsafe XML")
            return ET.fromstring(b)
        wb = xml("xl/workbook.xml")
        rels = xml("xl/_rels/workbook.xml.rels")
        targets = {}
        for r in rels.findall(PKG + "Relationship"):
            if r.attrib.get("TargetMode") == "External" or not r.attrib.get("Type", "").endswith("/worksheet"):
                continue
            target = r.attrib["Target"]
            p = posixpath.normpath(target.lstrip("/") if target.startswith("/") else posixpath.join("xl", target))
            if not re.fullmatch(r"xl/worksheets/[A-Za-z0-9_-]+\.xml", p):
                raise ValueError("unexpected worksheet target")
            targets[r.attrib["Id"]] = p
        shared = []
        if "xl/sharedStrings.xml" in z.namelist():
            shared = ["".join(t.text or "" for t in item.iter(NS + "t")) for item in xml("xl/sharedStrings.xml").findall(NS + "si")]
        sheets = []
        for sheet in wb.findall(NS + "sheets/" + NS + "sheet"):
            name = sheet.attrib["name"]
            if name not in SHEET_NAMES[source_key]:
                continue
            rows = xml(targets[sheet.attrib[REL + "id"]]).findall(NS + "sheetData/" + NS + "row")
            headers, matches, notes = [], [], []
            note_sheet = "notes" in name.lower()
            pattern = r"yakima|\b2019\b" if source_key == KEY else MATERIAL_PATTERN
            header_limit = 30 if note_sheet else (8 if source_key == KEY else 12)
            match_limit = 16 if source_key == KEY else 28
            note_limit = 4 if source_key == KEY else 12
            cell_limit = 48 if source_key == KEY else 64
            text_limit = 2000 if note_sheet else 240
            omitted_rows = 0
            for row in rows:
                cells = []
                for c in row.findall(NS + "c"):
                    v = c.findtext(NS + "v")
                    kind = c.attrib.get("t", "n")
                    if kind == "s" and v is not None:
                        index = int(v)
                        if index < 0 or index >= len(shared):
                            raise ValueError("invalid shared string index")
                        v = shared[index]
                    elif kind == "inlineStr":
                        v = "".join(t.text or "" for t in c.iter(NS + "t"))
                    if v is None or not v.strip():
                        continue
                    cells.append({"cell": c.attrib.get("r"), "value": v[:text_limit], "type": kind,
                                  "formulaCached": c.find(NS + "f") is not None,
                                  "textTruncated": len(v) > text_limit})
                if not cells:
                    continue
                entry = {"row": row.attrib.get("r"), "cells": cells[:cell_limit],
                         "omittedNonemptyCells": max(0, len(cells) - cell_limit)}
                if len(headers) < header_limit:
                    headers.append(entry)
                elif any(re.search(pattern, cell["value"], re.I) for cell in cells) and len(matches) < match_limit:
                    matches.append(entry)
                elif any(re.search(r"\btons?\b|\btonnes?\b|method|reporting|estimate|exclud", cell["value"], re.I) for cell in cells) and len(notes) < note_limit:
                    notes.append(entry)
                else:
                    omitted_rows += 1
            sheets.append({"sheet": name, "preview": headers + matches + notes,
                           "omittedNonemptyRows": omitted_rows})
        if {s["sheet"] for s in sheets} != SHEET_NAMES[source_key]:
            raise ValueError("expected sheet inventory changed")
    return {"schema": "evercraft.circular-recovery.county-preview.v1" if source_key == KEY else "evercraft.circular-recovery.material-preview.v1", "sourceKey": source_key, "sha256": digest,
            "sheets": sheets, "unitsVerified": False, "rowsVerified": 0, "availableSupplyVerified": False,
            "formulasEvaluated": False, "productionChanged": False}

if __name__ == "__main__":
    if len(sys.argv) not in (3, 4):
        sys.exit("usage: wa-county-preview.py PRIVATE_DIRECTORY SHA256 [SOURCE_KEY]")
    print(json.dumps(preview(*sys.argv[1:]), ensure_ascii=True, indent=2))
