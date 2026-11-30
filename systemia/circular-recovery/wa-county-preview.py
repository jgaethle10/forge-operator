#!/usr/bin/env python3
"""Read-only bounded cell preview of the captured county workbook. Not validated observations."""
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

def preview(directory, digest):
    if not re.fullmatch(r"[a-f0-9]{64}", digest):
        raise ValueError("invalid digest")
    root = pathlib.Path(directory)
    s = root.lstat()
    if not root.is_absolute() or root.resolve() != root or not stat.S_ISDIR(s.st_mode) or s.st_uid != os.getuid() or s.st_mode & 0o077:
        raise ValueError("private directory required")
    with os.fdopen(os.open(root / (KEY + "-" + digest + ".xlsx"), os.O_RDONLY | os.O_NOFOLLOW), "rb") as f:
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
            if name not in {"Disposal Trends Summary", "2024", "2023", "2020", "2018"}:
                continue
            rows = xml(targets[sheet.attrib[REL + "id"]]).findall(NS + "sheetData/" + NS + "row")
            headers, matches, notes = [], [], []
            for row in rows:
                cells = []
                for c in row.findall(NS + "c"):
                    v = c.findtext(NS + "v")
                    kind = c.attrib.get("t", "n")
                    if kind == "s" and v is not None:
                        v = shared[int(v)]
                    elif kind == "inlineStr":
                        v = "".join(t.text or "" for t in c.iter(NS + "t"))
                    if v is None or not v.strip():
                        continue
                    cells.append({"cell": c.attrib.get("r"), "value": v[:240], "type": kind,
                                  "formulaCached": c.find(NS + "f") is not None})
                if not cells:
                    continue
                entry = {"row": row.attrib.get("r"), "cells": cells[:48]}
                if len(headers) < 8:
                    headers.append(entry)
                elif any(re.search(r"yakima|\b2019\b", c["value"], re.I) for c in cells) and len(matches) < 16:
                    matches.append(entry)
                elif any(re.search(r"\btons?\b|\btonnes?\b", c["value"], re.I) for c in cells) and len(notes) < 4:
                    notes.append(entry)
            sheets.append({"sheet": name, "preview": headers + matches + notes})
    return {"schema": "evercraft.circular-recovery.county-preview.v1", "sha256": digest,
            "sheets": sheets, "unitsVerified": False, "rowsVerified": 0, "availableSupplyVerified": False,
            "formulasEvaluated": False, "productionChanged": False}

if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("usage: wa-county-preview.py PRIVATE_DIRECTORY SHA256")
    print(json.dumps(preview(*sys.argv[1:]), ensure_ascii=True, indent=2))
