#!/usr/bin/env python3
"""Read-only extraction of source study citations and model download candidates."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import runpy
from urllib.parse import urlsplit

R = runpy.run_path(str(Path(__file__).with_name("review-pilot.py")))
FIELDS = {
    29: ("TSUNAMI_SCENARIO_NAME", "TSUNAMI_SCENARIO_DESCRIPTION", "STUDY_TYPE", "CITATION", "HYPERLINK"),
    35: ("STUDY_AREA_NAME", "STUDY_TYPE", "CITATION", "HYPERLINK", "MODEL_DATA_HYPERLINK", "DATA_FILE_SIZE"),
}
def build(root):
    receipt, counts, _, _, n = R["audit"](root)
    result = {}
    for layer, keys in FIELDS.items():
        rows = []
        for entry in receipt["files"]:
            name = entry["file"]
            if not name.startswith(f"{layer}-features-"):
                continue
            raw = (root/name).read_bytes()
            if hashlib.sha256(raw).hexdigest() != entry["sha256"]:
                raise ValueError("SOURCE_CHANGED_AFTER_AUDIT")
            for feature in json.loads(raw)["features"]:
                attrs = feature["attributes"]
                row = {"source_file":name,"objectid":attrs["OBJECTID"]}
                for key in keys:
                    value = attrs.get(key)
                    if value is not None and not isinstance(value,str):
                        raise ValueError("UNEXPECTED_CATALOG_FIELD_TYPE: "+key)
                    row[key] = value
                    if key.endswith("HYPERLINK") and value:
                        u = urlsplit(value)
                        row[key+"_host"] = u.hostname
                        row[key+"_review"] = "REVIEW_REQUIRED" if u.scheme=="https" and u.hostname and not u.username and not u.password else "HOLD"
                rows.append(row)
        if len(rows) != counts[str(layer)]:
            raise ValueError("CATALOG_COUNT_MISMATCH")
        result[str(layer)] = rows
    return {"status":"CATALOG_EXTRACTED_DOWNLOADS_HELD","verified_raw_files":n,
            "capture_receipt_sha256":hashlib.sha256((root/"receipt.json").read_bytes()).hexdigest(),
            "studies":result,"holds":["No link automatically followed.","Review host, licensing, size, archive format, scenario, CRS and units before downloading.","No public safety or routing conclusions."]}
if __name__=="__main__":
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--evidence",type=Path,required=True)
    p.add_argument("--out",type=Path,required=True)
    a=p.parse_args()
    report=build(a.evidence)
    with a.out.open("x") as f:
        json.dump(report,f,indent=2)
        f.write("\n")
    print(json.dumps(report,indent=2))
