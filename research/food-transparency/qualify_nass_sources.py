#!/usr/bin/env python3
"""Bounded public NASS source qualification; never a county yield estimate or dispatch."""
import argparse
import datetime as dt
import json
import os
import re
from html.parser import HTMLParser
from pathlib import Path
import urllib.request
from urllib.parse import urlsplit
from collect_fda import sha, encoded, write_once
from collect_regional_census import ROOT

SOURCES={
 "discontinuation":"https://data.nass.usda.gov/newsroom/notices/2024/04-09-2024",
 "reinstatement":"https://data.nass.usda.gov/newsroom/notices/2025/03-19-2025",
 "county_survey":"https://data.nass.usda.gov/Surveys/Guide_to_NASS_Surveys/County_Agricultural_Production/index.php",
}
HOSTS={"data.nass.usda.gov","www.nass.usda.gov","sb.nass.usda.gov","nass.usda.gov"}
LIMIT=4*1024*1024
REVIEW="464d9982e7cb67bf3250445ba906779378953d6df6f07067f6a924ddbecffc2b"

class Redirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        u=urlsplit(newurl)
        if u.scheme!="https" or u.hostname not in HOSTS or u.username or u.password or u.port not in (None,443):
            raise ValueError("untrusted redirect")
        return super().redirect_request(req,fp,code,msg,headers,newurl)

class Text(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts=[]
        self.hidden=0
    def handle_starttag(self,tag,attrs):
        if tag in ("script","style"):
            self.hidden+=1
    def handle_endtag(self,tag):
        if tag in ("script","style") and self.hidden:
            self.hidden-=1
    def handle_data(self,data):
        if not self.hidden:
            self.parts.append(data)

def visible(raw):
    p=Text()
    p.feed(raw.decode("utf-8",errors="replace"))
    return " ".join(" ".join(p.parts).casefold().split())

def fetch(url):
    req=urllib.request.Request(url,headers={"User-Agent":"EvercraftFoodTransparency/0.13","Accept":"text/html"})
    with urllib.request.build_opener(Redirect()).open(req,timeout=30) as r:
        raw=r.read(LIMIT+1)
        final=r.geturl()
    if len(raw)>LIMIT:
        raise ValueError("source exceeds bound")
    return raw,final

def qualify(texts):
    a,b,c=(texts[k] for k in SOURCES)
    if not all(s in a for s in ("discontinu","county estimates for crops and livestock","2024 production year")):
        raise ValueError("discontinuation wording needs review")
    if not all(s in b for s in ("reinstat","row crops","corn","cotton","peanuts","rice","sorghum","soybeans","small grain","barley","oats","wheat")):
        raise ValueError("reinstatement wording needs review")
    if not all(s in c for s in ("county agricultural production survey","selected crops","quick stats")):
        raise ValueError("county survey wording needs review")
    return {"status":"county_apple_series_not_qualified",
      "findings":["2024 NASS notice announced discontinuation of county estimates for crops and livestock.",
      "2025 notice reinstated named row and small-grain crop programs; apples are not named in those lists.",
      "County agricultural production survey covers selected crops. These notices do not establish the availability or absence of every historical county apple series."],
      "county_production_lb":None,"county_yield_lb_per_acre":None,
      "next_proof":"Query USDA Quick Stats for county 53077, apples, production and yield, separately by year and survey/census source. Preserve units, suppression, empty results and source date. Existing API credential only or authorized official export; do not substitute statewide averages.",
      "candidate_state_context":"https://release.nass.usda.gov/reports/ncit0526.pdf",
      "state_report_scope":"Washington state, not Yakima County; PDF not captured or validated by this run."}

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test",action="store_true")
    p.add_argument("--root",type=Path,default=ROOT)
    a=p.parse_args()
    if a.self_test:
        texts={"discontinuation":"discontinuing all county estimates for crops and livestock beginning with the 2024 production year",
        "reinstatement":"reinstating row crops corn cotton peanuts rice sorghum soybeans small grain barley oats wheat",
        "county_survey":"county agricultural production survey provides selected crops quick stats"}
        assert qualify(texts)["county_yield_lb_per_acre"] is None
        try:
            qualify({**texts,"reinstatement":"unrelated"})
        except ValueError:
            pass
        else:
            raise AssertionError("invalid source accepted")
        print("FOOD_NASS_SOURCE_QUALIFICATION_SELF_TEST PASS")
        return
    b=(a.root/"systemia-review"/(REVIEW+".json")).read_bytes()
    if sha(b)!=REVIEW or json.loads(b).get("status")!="local_evidence_reconciled_not_admitted":
        raise ValueError("review lineage mismatch")
    texts={}
    refs=[]
    for k,url in SOURCES.items():
        raw,final=fetch(url)
        h=sha(raw)
        write_once(a.root/"regional"/"source-qualification"/"raw"/(h+".html"),raw)
        texts[k]=visible(raw)
        refs.append({"source_id":k,"requested_url":url,"final_url":final,"sha256":h,
          "retrieved_at_utc":dt.datetime.now(dt.timezone.utc).isoformat(),"evidence_state":"REPORTED"})
    result={"schema":"evercraft.food-transparency.nass-source-qualification.v1",
      "mission_key":"FOOD-TRANSPARENCY-001","work_key":"qualify-apple-production-volume-yield",
      "review_sha256":REVIEW,"sources":refs,**qualify(texts),
      "runtime_dispatched":False,"execution_gate_granted":False,"publication":"held","partner_outreach":"held"}
    raw=encoded(result)
    h=sha(raw)
    path=a.root/"regional"/"source-qualification"/"receipts"/(h+".json")
    write_once(path,raw)
    print(json.dumps({**result,"receipt_sha256":h,"path":str(path)},indent=2))

if __name__=="__main__":
    main()
