#!/usr/bin/env python3
"""Build a self-contained georeferenced research viewer from the audited Ocean Shores capture.
No routing, live alerts, online maps, third-party dependencies or public release."""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import runpy

R=runpy.run_path(str(Path(__file__).with_name("review-pilot.py")))
BBOX=[float(x) for x in R["BBOX"].split(",")]
LIMIT=12*1024*1024
def build(root):
    receipt,counts,geometries,_,n=R["audit"](root)
    # Existing renderer checks coordinates, ring closure and minimum vertices.
    R["make_svg"](geometries,counts)
    data={"region":"Ocean Shores research envelope","bbox":BBOX,"crs":"EPSG:4326",
          "captured":receipt["finished_utc"],"counts":counts,
          "receipt_sha256":hashlib.sha256((root/"receipt.json").read_bytes()).hexdigest(),
          "layers":geometries,"verified_raw_files":n}
    raw=json.dumps(data,separators=(",",":"),allow_nan=False).encode()
    if len(raw)>LIMIT: raise ValueError("REGION_BUNDLE_SIZE_CAP")
    template=Path(__file__).with_name("regional-viewer.template.html").read_text()
    if template.count("__SAFEREACH_REGION_DATA__")!=1: raise ValueError("TEMPLATE_MARKER")
    return template.replace("__SAFEREACH_REGION_DATA__",raw.decode().replace("<","\\u003c")),data
if __name__=="__main__":
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--evidence",type=Path,required=True)
    p.add_argument("--out",type=Path,required=True)
    a=p.parse_args()
    page,data=build(a.evidence)
    a.out.mkdir(mode=0o700,exist_ok=False)
    target=a.out/"ocean-shores-private-region.html"
    target.write_text(page)
    report={"status":"REGIONAL_RESEARCH_VIEWER_BUILT_REVIEW_REQUIRED",
            "sha256":hashlib.sha256(target.read_bytes()).hexdigest(),"bytes":target.stat().st_size,
            "source_receipt_sha256":data["receipt_sha256"],"counts":data["counts"],"verified_raw_files":data["verified_raw_files"],
            "holds":["Private research overlay, no basemap or pedestrian network.",
                     "No operational route or refuge validation.",
                     "Device geolocation and offline recovery require browser and phone proof.",
                     "Cannon Beach source acquisition pending."]}
    (a.out/"receipt.json").write_text(json.dumps(report,indent=2)+"\n")
    print(json.dumps(report,indent=2))
    print("VIEWER="+str(target))
