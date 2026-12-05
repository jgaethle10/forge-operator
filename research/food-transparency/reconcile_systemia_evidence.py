#!/usr/bin/env python3
"""Reconcile existing local food research for Systemia review, never admit or dispatch."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from collect_fda import sha, encoded, write_once
from collect_archive import spec, unpack
from build_archive_explorer import load as load_archive
from build_food_passport import load as load_products
from build_ingredient_index import index as ingredient_index
from build_faie_handoff import packet
from collect_regional_census import ROOT, extract, URL

INDEX="23613f60d629b69df81f737eace5f903e8d698d4aeaf5cbce56f788e12ce130a"
PRODUCTS=["716ced5c27c72828efb21a3b79a50a83464a333333e9887b79e507b03409205c","aec7b5ada405d47a84cd6f072be76acde8564a4bbe4d2f081e814dc37ca73615"]
HANDOFF="bd470699fb52ecbbd960700d24a7ab4a84d4f7d4462b350a533973dbc7435547"
REGIONAL="61ad9da0128f0d3091562309da827519b1d943623945612c2fdcdef0333eab77"
VIEWS={"archive/explorer":"c397b9e3eb93a2103601c2fdd62837d5beaba718d7d96282196f44ada01a54dd","products/explorer":"b3f6e7f7ff8f602f1e5a4923f59d58d500376ab27a1241fb9c0bc55f61e622ce","products/ingredients":"3ded29fc8c60376ba203ccbd25c1d16cfdd8d9c3b834b50d72668c9ff90c5ea2"}

def checked(directory,digest,suffix):
    if not isinstance(digest,str) or not re.fullmatch(r"[a-f0-9]{64}",digest):
        raise ValueError("invalid evidence digest")
    p=directory/(digest+suffix)
    b=p.read_bytes()
    if sha(b)!=digest:
        raise ValueError("evidence hash mismatch: "+str(p))
    return b

def ensure(condition,message):
    if not condition:
        raise ValueError(message)

def reconcile(root):
    a=load_archive(root/"archive",INDEX)
    r=a["receipt"]
    ar=root/"archive"
    manifest=checked(ar/"manifests",r["manifest_sha256"],".json")
    again=checked(ar/"manifests",r["manifest_recheck_sha256"],".json")
    date,total,parts=spec(manifest)
    ensure(spec(again)==(date,total,parts),"manifest replay mismatch")
    ensure(date==r["export_date"] and total==r["records"],"manifest receipt mismatch")
    actual=[]
    locators={(x[9],x[10]):x[11] for x in a["rows"]+a["review"]}
    for p in r["partitions"]:
        rows=unpack(checked(ar/"partitions",p["sha256"],".zip"))
        ensure(len(rows)==p["records"],"partition length mismatch")
        for i,row in enumerate(rows):
            ensure(locators.pop((p["sha256"],i),None)==sha(encoded(row)),"archive row replay mismatch")
        actual.append((p["url"],p["records"]))
    ensure(not locators and sorted(actual)==sorted((p["file"],p["records"]) for p in parts),"archive coverage mismatch")
    products=load_products(root/"products",PRODUCTS)
    ingredients=ingredient_index(products)
    prior=json.loads(checked(root/"faie-handoffs",HANDOFF,".json"))
    q=prior["question"]
    ensure(prior==packet(a,products,q["topic"],q["geography"],q["decision"]),"FAIE packet replay mismatch")
    regional=json.loads(checked(root/"regional"/"handoffs",REGIONAL,".json"))
    ensure(regional["prior_handoff_sha256"]==HANDOFF and regional["prior_handoff"]==prior,"regional lineage mismatch")
    e=regional["regional_evidence"]
    ensure(e["source_url"]==URL and e["pdf_page"]==2 and e["evidence_state"]=="REPORTED","regional scope mismatch")
    pdf=checked(root/"regional"/"raw",e["pdf_sha256"],".pdf")
    text=checked(root/"regional"/"text",e["page_text_sha256"],".txt")
    binary=shutil.which("pdftotext")
    ensure(binary is not None,"pdftotext required for local replay; no installation attempted")
    with tempfile.TemporaryDirectory() as d:
        p=Path(d)/"source.pdf"
        p.write_bytes(pdf)
        replay=subprocess.run([binary,"-f","2","-l","2","-layout",str(p),"-"],check=True,capture_output=True,timeout=30).stdout
    ensure(replay==text,"PDF extraction replay mismatch")
    row,values=extract(text.decode("utf-8"))
    ensure(row==e["source_row"] and values==e["reported_values"],"regional values mismatch")
    old,new=values["2017"]["acres"],values["2022"]["acres"]
    ensure(e["derived"]=={"acreage_change_2017_to_2022":new-old,"acreage_percent_change":round((new-old)/old*100,2)},"derived values mismatch")
    for rel,h in VIEWS.items():
        ensure(sha((root/rel/h/"index.html").read_bytes())==h,"preview hash mismatch")
    return {"schema":"evercraft.food-transparency.systemia-review-candidate.v1",
        "mission_key":"FOOD-TRANSPARENCY-001","status":"local_evidence_reconciled_not_admitted",
        "canonical_intake":2596,"engineering_pr":2597,"continuity_issue":1426,"unified_review_reference":2714,
        "verification":{"archive_original_rows_replayed":total,"archive_index_sha256":INDEX,"archive_receipt_sha256":a["receipt_sha256"],"archive_export_date":date,
        "product_observations":len(products["products"]),"distinct_fdc_ids":len({p["fdcId"] for p in products["products"]}),
        "product_snapshots":PRODUCTS,"product_capture_dates":[s["retrieved_at_utc"] for s in products["sources"]],
        "ingredient_phrases":len(ingredients["phrases"]),"regional_handoff_sha256":REGIONAL,"regional_pdf_sha256":e["pdf_sha256"],"regional_observation_years":[2017,2022],
        "prior_faie_handoff_sha256":HANDOFF,"preview_hashes":VIEWS},
        "proposed_next_work":{"goal_key":"food-transparency-regional-source-expansion","work_key":"qualify-apple-production-volume-yield",
          "dedupe_key":"FOOD-TRANSPARENCY-001:qualify-apple-production-volume-yield",
          "owner":"Systemia/FAIE proposed; unassigned","result_criterion":"Document official source, geography, years, units, missing/suppressed values and bounded replay proof; no demand or yield inference from acreage.",
          "side_effects":"Read-only official source research and isolated candidate evidence only",
          "max_parallel":1,"requires_existing_admission":True},
        "source_freshness":"Historical pinned evidence only; fresh source checks not performed.",
        "runtime":{"admission":False,"lease":False,"heartbeat_verified":False,"new_scheduler":False},
        "publication":"held","partner_outreach":"held","production_mutation":False}

def self_test():
    with tempfile.TemporaryDirectory() as d:
        p=Path(d)
        data=b"fixture"
        h=sha(data)
        (p/(h+".bin")).write_bytes(data)
        ensure(checked(p,h,".bin")==data,"fixture read")
        (p/(h+".bin")).write_bytes(b"tampered")
        for x in (h,"../bad"):
            try:
                checked(p,x,".bin")
            except ValueError:
                pass
            else:
                raise AssertionError("bad evidence accepted")
    print("FOOD_SYSTEMIA_RECONCILIATION_SELF_TEST PASS")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test",action="store_true")
    p.add_argument("--root",type=Path,default=ROOT)
    a=p.parse_args()
    if a.self_test:
        self_test()
        return
    doc=reconcile(a.root)
    b=encoded(doc)
    h=sha(b)
    path=a.root/"systemia-review"/(h+".json")
    write_once(path,b)
    print(json.dumps({"status":doc["status"],"sha256":h,"path":str(path),"verification":doc["verification"],"runtime":doc["runtime"],"publication":"held"},indent=2))
if __name__=="__main__":
    main()
