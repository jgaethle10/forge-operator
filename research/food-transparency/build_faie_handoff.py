#!/usr/bin/env python3
"""FAIE food-system evidence handoff candidate. Local-only, not runtime admission."""
import argparse
import json
import os
from pathlib import Path
import re
from collect_fda import encoded, sha, write_once
from build_archive_explorer import load as load_archive
from build_food_passport import load as load_products

ROOT=Path(os.environ.get("XDG_STATE_HOME",Path.home()/".local/state"))/"evercraft-food-transparency"
def word_match(value,topic):
    return isinstance(value,str) and re.search(r"(?<!\w)"+re.escape(topic)+r"(?!\w)",value,re.I) is not None

def packet(archive,products,topic,geography,question):
    # Product descriptions only for recall search: reason/lot text must not be
    # interpreted as the commodity itself. Even description hits are lexical.
    recalls=[r for r in archive["rows"] if word_match(r[5],topic)]
    labels=[p for p in products["products"] if word_match(p.get("description"),topic) or word_match(p.get("ingredients"),topic)]
    ar=archive["receipt"]
    return {
      "schema":"evercraft.food-transparency.faie-handoff-candidate.v1",
      "mission":"FOOD-TRANSPARENCY-001",
      "status":"candidate_not_admitted",
      "partner":{"name":"AgNormal","state":"hypothetical_design_partner","authorization":"not_confirmed","outreach":"held"},
      "question":{"geography":geography,"topic":topic,"decision":question,"site_coordinates":None},
      "sense":[
        {"kind":"FDA national historical enforcement snapshot","scope":"national_source_not_site_specific",
         "source":"https://open.fda.gov/apis/food/enforcement/","export_date":ar["export_date"],
         "receipt_sha256":archive["receipt_sha256"],"index_sha256":ar["index_sha256"],
         "rows_indexed":ar["records"],"identified_rows":ar["identified_records"],
         "description_whole_phrase_matches":len(recalls),"displayed":min(10,len(recalls)),
         "samples":[{"recall_number":r[0],"report_date":r[1],"classification":r[2],"source_status":r[3],"product":r[5],"reason":r[6],"lot":r[7],"partition_sha256":r[9],"source_row_index":r[10],"source_row_sha256":r[11]} for r in recalls[:10]],
         "interpretation":"Lexical historical matches only; not local incidents, unique events, incidence rates, or current safety findings."},
        {"kind":"USDA branded label sample","scope":"bounded_search_sample_not_site_specific",
         "source":"https://fdc.nal.usda.gov/","observations":len(products["products"]),
         "source_receipts":[{"query":r["query"],"receipt_sha256":r["receipt_sha256"],"raw_sha256":r["raw_sha256"],"retrieved_at_utc":r["retrieved_at_utc"]} for r in products["sources"]],
         "description_or_label_whole_phrase_matches":len(labels),"displayed":min(10,len(labels)),
         "samples":[{"fdc_id":p["fdcId"],"description":p.get("description"),"receipt_sha256":p["receipt_sha256"],"raw_sha256":p["raw_sha256"],"source_row_index":p["source_row_index"],"source_row_sha256":p["source_row_sha256"]} for p in labels[:10]],
         "interpretation":"Text matches only; no sourcing, demand, sales volume or ingredient absence inference."}],
      "challenge":[
        "A product label or recall description does not establish farm origin, local production, destination or demand.",
        "Recall row counts lack a production/exposure denominator and cannot estimate risk rates.",
        "An empty search is a coverage or vocabulary result, not evidence of absence.",
        "No site, water entitlement, growing method, operating economics or partner data has been verified by this packet."],
      "unknowns":["Actual partner decision and permissioned inputs","Specific site or supply corridor","Regional production and seasonal availability","Documented farm-to-product relationships","Water, climate, soil, energy and operating constraints","Buyer demand and logistics economics"],
      "evidence_acquisition_queue":[
        {"rank":1,"action":"Confirm one real decision and geography with a willing design partner through existing authorized process","owner":"human gate","state":"held"},
        {"rank":2,"action":"Qualify USDA NASS production and acreage data for the selected commodity/geography; preserve suppression and year","owner":"Systemia/FAIE candidate","state":"not_executed"},
        {"rank":3,"action":"Run existing FAIE water, drought, soil and climate investigations for the confirmed geography/site","owner":"Systemia/FAIE candidate","state":"not_executed"},
        {"rank":4,"action":"Acquire documented facility, processor and distribution links plus regional market evidence","owner":"Systemia candidate","state":"not_executed"},
        {"rank":5,"action":"Compare alternatives under explicit assumptions and human review; qualify existing partner launch and evidence gates","owner":"Systemia/FAIE candidate","state":"not_executed"}],
      "decide":{"readiness":"evidence_gaps","site_suitability":None,"recommendation":None,"authority":"human_review_only"},
      "publication":"held","production_mutation":False}

def self_test():
    a={"receipt":{"export_date":"fixture","index_sha256":"fixture","records":2,"identified_records":2},"receipt_sha256":"fixture","rows":[("A","20260101","Class I","Terminated","Firm","Apple slices","reason","lot","dist","part",0,"row"),("B","20260101","Class II","Terminated","Firm","Pineapple","reason","lot","dist","part",1,"row")]}
    p={"products":[],"sources":[]}
    r=packet(a,p,"apple","Yakima Valley, WA","Hypothetical decision")
    assert r["sense"][0]["description_whole_phrase_matches"]==1
    assert r["sense"][1]["description_or_label_whole_phrase_matches"]==0
    assert r["decide"]["site_suitability"] is None and r["decide"]["recommendation"] is None
    assert r["partner"]["authorization"]=="not_confirmed"
    assert r["status"]=="candidate_not_admitted"
    print("FOOD_FAIE_HANDOFF_SELF_TEST PASS")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test",action="store_true")
    p.add_argument("--root",type=Path,default=ROOT)
    p.add_argument("--index-sha")
    p.add_argument("--normalized-sha",action="append",default=[])
    p.add_argument("--topic")
    p.add_argument("--geography")
    p.add_argument("--question")
    a=p.parse_args()
    if a.self_test:
        self_test()
        return
    if not a.index_sha or not a.normalized_sha or len(set(a.normalized_sha))!=len(a.normalized_sha) or not all(isinstance(v,str) and 0<len(v.strip())<=240 for v in (a.topic,a.geography,a.question)):
        p.error("provide archive index, distinct product snapshots, topic, geography and question")
    archive=load_archive(a.root/"archive",a.index_sha)
    products=load_products(a.root/"products",a.normalized_sha)
    data=packet(archive,products,a.topic.strip(),a.geography.strip(),a.question.strip())
    payload=encoded(data)
    digest=sha(payload)
    path=a.root/"faie-handoffs"/(digest+".json")
    write_once(path,payload)
    print(json.dumps({"status":data["status"],"path":str(path),"sha256":digest,
      "topic":a.topic,"national_archive_rows":data["sense"][0]["rows_indexed"],
      "national_description_matches":data["sense"][0]["description_whole_phrase_matches"],
      "sample_label_matches":data["sense"][1]["description_or_label_whole_phrase_matches"],
      "next_proof_requests":len(data["evidence_acquisition_queue"]),"decision_readiness":data["decide"]["readiness"],
      "publication":"held"},indent=2))

if __name__=="__main__":
    main()
