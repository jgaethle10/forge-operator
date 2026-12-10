#!/usr/bin/env python3
"""USDA Census county apple acreage evidence; local FAIE candidate, no ingestion."""
import argparse
import datetime as dt
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import urllib.request
from collect_fda import sha, encoded, write_once

ROOT=Path(os.environ.get("XDG_STATE_HOME",Path.home()/".local/state"))/"evercraft-food-transparency"
URL="https://www.nass.usda.gov/sites/default/files/publications/agcensus/2022/Full_Report/Volume_1%2C_Chapter_2_County_Level/Washington/st53_2_031_031.pdf"
MAX=16*1024*1024
# Reviewed against official PDF page 2, printed Washington 407, Table 31.
EXPECTED=(438,53703,418,48870,168,4834,496,58670,463,53817,223,4853)
FIELDS=("farms","acres","bearing_age_farms","bearing_age_acres","nonbearing_age_farms","nonbearing_age_acres")

def extract(text):
    # Fail closed if layout or official values change. Never infer suppressed cells.
    match=re.search(r"(?im)^\s*APPLES\s*[-–]\s*Con\.\s*$",text)
    if not match:
        raise ValueError("apple continuation heading missing")
    section=text[match.end():]
    end=re.search(r"(?im)^\s*APRICOTS\s*$",section)
    if not end:
        raise ValueError("next crop heading missing")
    section=section[:end.start()]
    rows=re.findall(r"(?im)^\s*Yakima\b[^\n]*",section)
    if len(rows)!=1:
        raise ValueError("ambiguous Yakima row")
    row=rows[0].strip()
    cells=tuple(int(x.replace(",","")) for x in re.findall(r"[\d,]+",row))
    if cells!=EXPECTED:
        raise ValueError("review required: row differs from visually reviewed source")
    return row,{"2022":dict(zip(FIELDS,cells[:6])),"2017":dict(zip(FIELDS,cells[6:]))}

def fetch_pdf():
    req=urllib.request.Request(URL,headers={"User-Agent":"EvercraftFoodTransparency/0.10"})
    with urllib.request.urlopen(req,timeout=60) as r:
        from urllib.parse import urlsplit
        u=urlsplit(r.geturl())
        if u.scheme!="https" or u.hostname not in {"www.nass.usda.gov","nass.usda.gov","data.nass.usda.gov"}:
            raise ValueError("unexpected source destination")
        data=r.read(MAX+1)
    if len(data)>MAX or not data.startswith(b"%PDF-"):
        raise ValueError("invalid or oversized PDF")
    return data

def verify_candidate(root,digest):
    if not re.fullmatch(r"[a-f0-9]{64}",digest):
        raise ValueError("invalid candidate digest")
    b=(root/"faie-handoffs"/(digest+".json")).read_bytes()
    if sha(b)!=digest:
        raise ValueError("candidate hash mismatch")
    r=json.loads(b)
    if r.get("schema")!="evercraft.food-transparency.faie-handoff-candidate.v1" or r.get("status")!="candidate_not_admitted" or r.get("question",{}).get("topic","").casefold()!="apple" or r.get("question",{}).get("geography")!="Yakima Valley, WA":
        raise ValueError("candidate outside pilot scope")
    return r

def build(root,pdf,candidate,digest):
    ph=sha(pdf)
    path=root/"regional"/"raw"/(ph+".pdf")
    write_once(path,pdf)
    binary=shutil.which("pdftotext")
    if not binary:
        raise RuntimeError("pdftotext not available; source PDF preserved; no package installed")
    result=subprocess.run([binary,"-f","2","-l","2","-layout",str(path),"-"],check=True,capture_output=True,timeout=30)
    raw=result.stdout
    th=sha(raw)
    write_once(root/"regional"/"text"/(th+".txt"),raw)
    row,values=extract(raw.decode("utf-8"))
    a,b=values["2017"]["acres"],values["2022"]["acres"]
    evidence={"kind":"USDA NASS Census of Agriculture","evidence_state":"REPORTED",
        "scope":"Yakima County, Washington (FIPS 53077); county is not the entire Yakima Valley",
        "commodity":"apples","source_url":URL,"table":31,"pdf_page":2,"printed_page":"Washington 407",
        "retrieved_at_utc":dt.datetime.now(dt.timezone.utc).isoformat(),
        "pdf_sha256":ph,"page_text_sha256":th,"source_row":row,"reported_values":values,
        "derived":{"acreage_change_2017_to_2022":b-a,"acreage_percent_change":round((b-a)/a*100,2)},
        "limitations":["Historical census acreage and farms, not current output volume, yield, sales or unmet demand.",
        "Reported total acreage preserved independently of rounded components.",
        "Farm counts in bearing and nonbearing categories may overlap.",
        "No farm identity, origin of finished foods, site suitability or causal explanation inferred."]}
    doc={"schema":"evercraft.food-transparency.regional-evidence-candidate.v1",
        "mission":"FOOD-TRANSPARENCY-001","status":"candidate_not_admitted",
        "prior_handoff_sha256":digest,"prior_handoff":candidate,"regional_evidence":evidence,
        "next_proof":["Qualify newer production volume and yield data.",
          "Acquire regional packing, storage and distribution capacity evidence.",
          "Use existing FAIE water, soil and climate workflows for actual confirmed sites.",
          "Confirm partner decision and authorized inputs before outreach."],
        "decision_readiness":"evidence_gaps","publication":"held","partner_outreach":"held","production_mutation":False}
    payload=encoded(doc)
    h=sha(payload)
    out=root/"regional"/"handoffs"/(h+".json")
    write_once(out,payload)
    return {"status":doc["status"],"path":str(out),"sha256":h,"pdf_sha256":ph,"page_text_sha256":th,"reported_values":values,"derived":evidence["derived"],"decision_readiness":doc["decision_readiness"],"publication":"held"}

def self_test():
    t="APPLES - Con.\n Counties - Con.\n Whitman 5 43\n Yakima ........ 438 53,703 418 48,870 168 4,834 496 58,670 463 53,817 223 4,853\n APRICOTS\n Yakima 54 546\n"
    _,v=extract(t)
    assert v["2022"]["acres"]==53703 and v["2017"]["farms"]==496
    for bad in (t.replace("53,703","(D)"),t.replace("53,703","53,704"),t.replace("APPLES","PEARS")):
        try:
            extract(bad)
        except ValueError:
            pass
        else:
            raise AssertionError("unreviewed source accepted")
    print("FOOD_REGIONAL_CENSUS_SELF_TEST PASS")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    m=p.add_mutually_exclusive_group(required=True)
    m.add_argument("--self-test",action="store_true")
    m.add_argument("--handoff-sha")
    p.add_argument("--root",type=Path,default=ROOT)
    a=p.parse_args()
    if a.self_test:
        self_test()
        return
    candidate=verify_candidate(a.root,a.handoff_sha)
    print(json.dumps(build(a.root,fetch_pdf(),candidate,a.handoff_sha),indent=2))
if __name__=="__main__":
    main()
