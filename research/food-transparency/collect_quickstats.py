#!/usr/bin/env python3
"""Read-only Quick Stats county apple series discovery. No credential creation."""
import argparse
import csv
import datetime as dt
import io
import json
import os
from pathlib import Path
import re
import urllib.request
import urllib.error
from urllib.parse import urlencode
from collect_fda import sha, encoded, write_once
from collect_regional_census import ROOT

PARENT="cd385fc4027a60c88106d8b67b0799241fcbe54219f2f4a61630bbd65356b7ef"
BASE="https://quickstats.nass.usda.gov/api/"
MAX=16*1024*1024
MAX_ROWS=5000
SCOPE={"commodity_desc":"APPLES","state_alpha":"WA","county_ansi":"077","agg_level_desc":"COUNTY"}
FIELDS=("source_desc","commodity_desc","state_alpha","county_ansi","agg_level_desc","year","statisticcat_desc","unit_desc","short_desc","Value")

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        raise ValueError("redirect_refused")

def fetch(resource,params,key):
    url=BASE+resource+"/?"+urlencode({**params,"key":key})
    try:
        with urllib.request.build_opener(NoRedirect()).open(
            urllib.request.Request(url,headers={"Accept":"application/json","User-Agent":"EvercraftFoodTransparency/0.14"}),timeout=40) as r:
            b=r.read(MAX+1)
    except urllib.error.HTTPError as e:
        raise ValueError("quickstats_http_"+str(e.code)) from None
    except Exception:
        raise ValueError("quickstats_transport_failed") from None
    if len(b)>MAX or key.encode() in b:
        raise ValueError("response_size_or_credential_guard")
    return b

def classify(value):
    t=value.strip()
    if re.fullmatch(r"[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?",t):
        return "numeric_reported"
    if t in ("(D)","(Z)","(NA)","(X)","(S)","(H)","(L)","(P)"):
        return "source_marker"
    return "uninterpreted"

def examine(rows,program=None):
    if not isinstance(rows,list) or len(rows)>MAX_ROWS:
        raise ValueError("unexpected_row_count")
    items=[]
    coverage={}
    for i,row in enumerate(rows):
        if not isinstance(row,dict) or any(not isinstance(row.get(k),str) for k in FIELDS):
            raise ValueError("unexpected_row_schema")
        if any(row[k].strip().upper()!=v for k,v in SCOPE.items()):
            raise ValueError("row_outside_county_scope")
        if program and row["source_desc"]!=program:
            raise ValueError("program_mismatch")
        if row["source_desc"] not in ("SURVEY","CENSUS") or not re.fullmatch(r"\d{4}",row["year"]):
            raise ValueError("unexpected_program_or_year")
        cat=row["statisticcat_desc"].strip().upper()
        k=(row["source_desc"],cat,row["unit_desc"],row["short_desc"])
        coverage.setdefault(k,[]).append(row["year"])
        if cat in ("PRODUCTION","YIELD"):
            items.append({"source_row_index":i,"source_row_sha256":sha(encoded(row)),
              "source_desc":row["source_desc"],"year":row["year"],"statisticcat_desc":cat,
              "unit_desc":row["unit_desc"],"short_desc":row["short_desc"],
              "value_as_reported":row["Value"],"value_state":classify(row["Value"]),
              "domain_desc":row.get("domain_desc"),"domaincat_desc":row.get("domaincat_desc"),
              "class_desc":row.get("class_desc"),"util_practice_desc":row.get("util_practice_desc"),
              "prodn_practice_desc":row.get("prodn_practice_desc"),"reference_period_desc":row.get("reference_period_desc"),
              "load_time":row.get("load_time")})
    return {"rows":len(rows),"series_inventory":[{"program":k[0],"category":k[1],"unit":k[2],"data_item":k[3],"years":sorted(set(v)),"rows":len(v)} for k,v in sorted(coverage.items())],
      "production_yield_rows":items,"numeric_candidate_rows":sum(x["value_state"]=="numeric_reported" for x in items)}

def preserve(root,b,suffix):
    h=sha(b)
    write_once(root/"raw"/(h+suffix),b)
    return h

def api_query(root,key):
    results=[]
    for program in ("SURVEY","CENSUS"):
        params={**SCOPE,"source_desc":program}
        count_raw=fetch("get_counts",params,key)
        ch=preserve(root,count_raw,".json")
        n=json.loads(count_raw)["count"]
        if not re.fullmatch(r"\d+",str(n)) or int(n)>MAX_ROWS:
            raise ValueError("count_invalid_or_above_canary_bound")
        n=int(n)
        ref={"program":program,"query":params,"count_sha256":ch,"reported_count":n}
        if n:
            raw=fetch("api_GET",{**params,"format":"JSON"},key)
            h=preserve(root,raw,".json")
            rows=json.loads(raw)["data"]
            if len(rows)!=n:
                raise ValueError("count_retrieval_mismatch")
            ref.update({"data_sha256":h,**examine(rows,program)})
        else:
            ref.update(examine([],program))
        results.append(ref)
    return results

def self_test():
    row={**SCOPE,"source_desc":"SURVEY","year":"2022","statisticcat_desc":"PRODUCTION","unit_desc":"LB","short_desc":"APPLES - PRODUCTION, MEASURED IN LB","Value":"(D)"}
    r=examine([row,{**row,"Value":"1,200"}],"SURVEY")
    assert r["rows"]==2 and r["numeric_candidate_rows"]==1
    assert r["production_yield_rows"][0]["value_state"]=="source_marker"
    assert examine([])["rows"]==0 and classify("(Z)")=="source_marker"
    for bad in ({**row,"county_ansi":"001"},{**row,"source_desc":"CENSUS"},{**row,"Value":None}):
        try:
            examine([bad],"SURVEY")
        except ValueError:
            pass
        else:
            raise AssertionError("invalid scope or schema accepted")
    print("FOOD_QUICKSTATS_SELF_TEST PASS")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    modes=p.add_mutually_exclusive_group()
    modes.add_argument("--self-test",action="store_true")
    modes.add_argument("--csv",type=Path,help="Existing official scoped CSV export with API column names")
    p.add_argument("--root",type=Path,default=ROOT)
    a=p.parse_args()
    if a.self_test:
        self_test()
        return
    parent=(a.root/"regional"/"source-qualification"/"receipts"/(PARENT+".json")).read_bytes()
    if sha(parent)!=PARENT or json.loads(parent).get("status")!="county_apple_series_not_qualified":
        raise ValueError("qualification_lineage_mismatch")
    root=a.root/"regional"/"quickstats"
    if a.csv:
        with a.csv.open("rb") as f:
            raw=f.read(MAX+1)
        if len(raw)>MAX:
            raise ValueError("export_too_large")
        h=preserve(root,raw,".csv")
        rows=list(csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))))
        result=[{"data_sha256":h,**examine(rows)}]
        mode="owner_supplied_export_unverified_origin_or_completeness"
    else:
        key=os.environ.get("NASS_API_KEY") or os.environ.get("USDA_NASS_API_KEY")
        if not key:
            print(json.dumps({"status":"held_no_existing_quickstats_credential","official_export_option":"https://quickstats.nass.usda.gov/","network_requests":0}))
            return
        try:
            result=api_query(root,key)
        except Exception as e:
            # Never emit a URL, traceback or arbitrary upstream response.
            code=str(e)
            allowed=re.fullmatch(r"quickstats_http_\d+|quickstats_transport_failed|response_size_or_credential_guard|count_invalid_or_above_canary_bound|count_retrieval_mismatch|row_outside_county_scope|program_mismatch|unexpected_row_schema|unexpected_program_or_year|unexpected_row_count",code)
            print(json.dumps({"status":"held_source_query_failed","reason":code if allowed else "response_requires_review"}))
            raise SystemExit(1) from None
        mode="official_api_count_reconciled"
    numeric=sum(r["numeric_candidate_rows"] for r in result)
    doc={"schema":"evercraft.food-transparency.quickstats-candidate.v1","mission_key":"FOOD-TRANSPARENCY-001","qualification_sha256":PARENT,
      "source":"https://quickstats.nass.usda.gov/api","captured_at_utc":dt.datetime.now(dt.timezone.utc).isoformat(),
      "scope":SCOPE,"mode":mode,"status":"candidate_rows_require_series_review" if numeric else "no_numeric_production_yield_rows_in_capture",
      "numeric_candidate_rows":numeric,"program_results":result,
      "limitations":["No statewide substitution, zero imputation, unit conversion, aggregation, or selection of one definitive series.",
        "Empty results describe only captured query/export coverage, not universal absence.",
        "Owner-supplied CSV provenance and completeness require independent verification.",
        "Numeric candidates may represent distinct utilization, class, period or domain; not interchangeable."],
      "publication":"held","runtime_dispatched":False,"partner_outreach":"held"}
    raw=encoded(doc)
    h=sha(raw)
    path=root/"receipts"/(h+".json")
    write_once(path,raw)
    print(json.dumps({"status":doc["status"],"mode":mode,"receipt_sha256":h,"path":str(path),"numeric_candidate_rows":numeric,
      "program_summaries":[{"program":r.get("program"),"rows":r["rows"],"production_yield_rows":len(r["production_yield_rows"]),"series_inventory":r["series_inventory"]} for r in result]},indent=2))

if __name__=="__main__":
    main()
