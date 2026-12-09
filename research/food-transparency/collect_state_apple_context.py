#!/usr/bin/env python3
"""Credential-free state context, explicitly not a county production estimate."""
import argparse
import datetime as dt
import json
import os
from pathlib import Path
import re
from html.parser import HTMLParser
from collect_fda import sha, encoded, write_once
from collect_regional_census import ROOT
from qualify_nass_sources import fetch, visible

URL="https://sb.nass.usda.gov/Quick_Stats/Ag_Overview/stateOverview.php?state=WASHINGTON"
PARENT="cd385fc4027a60c88106d8b67b0799241fcbe54219f2f4a61630bbd65356b7ef"
NAMES=("APPLES","APPLES, UTILIZED","APPLES, FRESH MARKET","APPLES, PROCESSING")
COLS=("commodity","planted_all_purpose_acres","harvested_acres","yield","production","price_per_unit","value_of_production_dollars")

class Rows(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.rows=[]
        self.row=None
        self.cell=None
    def handle_starttag(self,tag,attrs):
        if tag=="tr":
            self.row=[]
        elif tag in ("td","th") and self.row is not None:
            self.cell=[]
    def handle_data(self,data):
        if self.cell is not None:
            self.cell.append(data)
    def handle_endtag(self,tag):
        if tag in ("td","th") and self.cell is not None:
            if self.row is not None:
                self.row.append(" ".join(" ".join(self.cell).split()))
            self.cell=None
        elif tag=="tr" and self.row is not None:
            self.rows.append(self.row)
            self.row=None

def extract(raw):
    text=visible(raw)
    if not re.search(r"2025\s+state agriculture overview\s+washington\b",text):
        raise ValueError("state/year header needs review")
    p=Rows()
    p.feed(raw.decode("utf-8",errors="replace"))
    found={}
    for row in p.rows:
        if len(row)==7 and row[0].upper() in NAMES:
            name=row[0].upper()
            if name in found:
                raise ValueError("ambiguous apple row")
            found[name]=dict(zip(COLS,row))
    if set(found)!=set(NAMES):
        raise ValueError("apple table incomplete")
    for name,row in found.items():
        if not re.fullmatch(r"[\d,]+ LB",row["production"].upper()):
            raise ValueError("production value or units need review")
    main=found["APPLES"]
    if not re.fullmatch(r"[\d,]+",main["harvested_acres"]) or not re.fullmatch(r"[\d,]+ LB\s*/\s*ACRE",main["yield"].upper()):
        raise ValueError("yield or acreage units need review")
    def pounds(row):
        return int(row["production"].split()[0].replace(",",""))
    if pounds(found["APPLES, UTILIZED"])!=pounds(found["APPLES, FRESH MARKET"])+pounds(found["APPLES, PROCESSING"]) or pounds(main)<pounds(found["APPLES, UTILIZED"]):
        raise ValueError("market allocation does not reconcile")
    m=re.search(r"as of:\s*([a-z]{3}/\d{1,2}/\d{4})",text)
    return {"survey_data_as_of":m.group(1) if m else None,"reported_rows":[found[n] for n in NAMES],
       "county_production_lb":None,"county_yield_lb_per_acre":None}

def self_test():
    raw=b"<h1>2025 STATE AGRICULTURE OVERVIEW</h1><p>Washington</p><table>"
    for n,a,y,v in [("APPLES","100","40 LB / ACRE","4,000 LB"),("APPLES, UTILIZED","","","3,000 LB"),("APPLES, FRESH MARKET","","","2,000 LB"),("APPLES, PROCESSING","","","1,000 LB")]:
        raw+=("<tr>"+ "".join("<td>"+x+"</td>" for x in (n,"",a,y,v,"",""))+"</tr>").encode()
    raw+=b"</table>"
    assert len(extract(raw)["reported_rows"])==4
    for bad in (raw.replace(b"Washington",b"Oregon"),raw.replace(b"1,000 LB",b"1,001 LB")):
        try:
            extract(bad)
        except ValueError:
            pass
        else:
            raise AssertionError("invalid source accepted")
    print("FOOD_STATE_APPLE_CONTEXT_SELF_TEST PASS")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test",action="store_true")
    p.add_argument("--root",type=Path,default=ROOT)
    a=p.parse_args()
    if a.self_test:
        self_test()
        return
    parent=(a.root/"regional"/"source-qualification"/"receipts"/(PARENT+".json")).read_bytes()
    if sha(parent)!=PARENT:
        raise ValueError("qualification lineage mismatch")
    raw,final=fetch(URL)
    h=sha(raw)
    root=a.root/"regional"/"state-context"
    write_once(root/"raw"/(h+".html"),raw)
    doc={"schema":"evercraft.food-transparency.state-apple-context.v1",
      "mission":"FOOD-TRANSPARENCY-001","evidence_state":"REPORTED",
      "scope":"Washington state, 2025 survey; not Yakima County",
      "requested_url":URL,"final_url":final,"raw_sha256":h,
      "retrieved_at_utc":dt.datetime.now(dt.timezone.utc).isoformat(),
      "qualification_sha256":PARENT,**extract(raw),
      "limitations":["No multiplication of county census acreage by state yield.","No farm, county output or current-year inference.","Source revisions preserved; new year requires separate review."],
      "publication":"held","runtime_dispatched":False}
    b=encoded(doc)
    digest=sha(b)
    path=root/"receipts"/(digest+".json")
    write_once(path,b)
    print(json.dumps({**doc,"receipt_sha256":digest,"path":str(path)},indent=2))
if __name__=="__main__":
    main()
