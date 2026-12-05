#!/usr/bin/env python3
"""Bounded USDA FoodData Central branded food evidence canary."""
import argparse
import datetime as dt
import json
import os
from pathlib import Path
import re
import tempfile
import urllib.parse
import urllib.request
from collect_fda import sha, encoded, write_once

BASE="https://api.nal.usda.gov/fdc/v1/foods/search"
DOC="https://fdc.nal.usda.gov/api-guide/"
ROOT=Path(os.environ.get("XDG_STATE_HOME",Path.home()/".local/state"))/"evercraft-food-transparency"/"products"
MAX=8*1024*1024

def normalize(raw):
    obj=json.loads(raw)
    rows=obj["foods"]
    if not isinstance(rows,list) or any(not isinstance(r,dict) for r in rows):
        raise ValueError("invalid food response")
    total=obj["totalHits"]
    if type(total) is not int or total<len(rows):
        raise ValueError("invalid source total")
    products=[]
    review=[]
    for i,r in enumerate(rows):
        p={k:r.get(k) for k in ("fdcId","description","dataType","gtinUpc","brandOwner","brandName","ingredients","marketCountry","publicationDate","modifiedDate","servingSize","servingSizeUnit","householdServingFullText","foodNutrients")}
        p["source_row_index"]=i
        p["source_row_sha256"]=sha(encoded(r))
        gtin=p["gtinUpc"]
        p["barcode_status"]="source_string_present" if isinstance(gtin,str) and bool(re.fullmatch(r"[0-9]{8}|[0-9]{12,14}",gtin)) else "missing_or_unvalidated"
        if type(p["fdcId"]) is int and p["fdcId"]>0 and p["dataType"]=="Branded":
            products.append(p)
        else:
            review.append(p)
    return total,products,review

def capture(root,raw,query,stamp):
    digest=sha(raw)
    write_once(root/"raw"/(digest+".json"),raw)
    total,products,review=normalize(raw)
    doc={"source":"USDA FoodData Central","query":query,"raw_sha256":digest,"products":products,"review_required":review}
    payload=encoded(doc)
    norm=sha(payload)
    write_once(root/"normalized"/(norm+".json"),payload)
    receipt={"mission":"FOOD-TRANSPARENCY-001","lane":"food-passport","status":"bounded_product_search_review_required" if review else "bounded_product_search_captured",
      "source":BASE,"documentation":DOC,"retrieved_at_utc":stamp,"query":query,"source_total_hits":total,"records":len(products)+len(review),"identified_products":len(products),"review_required_records":len(review),
      "barcode_source_strings":sum(p["barcode_status"]=="source_string_present" for p in products),
      "ingredient_lists_present":sum(isinstance(p["ingredients"],str) and bool(p["ingredients"].strip()) for p in products),
      "raw_sha256":digest,"normalized_sha256":norm,"scope":"first page of branded search only; labels may be outdated; not recall clearance or allergen verification","publication":"held"}
    b=encoded(receipt)
    write_once(root/"receipts"/(sha(b)+".json"),b)
    return receipt

def live(root,query):
    # Demo key only for bounded founder canary; never persist secrets.
    data=encoded({"query":query,"dataType":["Branded"],"pageSize":25,"pageNumber":1})
    req=urllib.request.Request(BASE+"?api_key=DEMO_KEY",data=data,headers={"Content-Type":"application/json","Accept":"application/json","User-Agent":"EvercraftFoodTransparency/0.6"})
    with urllib.request.urlopen(req,timeout=45) as r:
        if urllib.parse.urlsplit(r.geturl()).hostname!="api.nal.usda.gov":
            raise ValueError("unexpected source host")
        raw=r.read(MAX+1)
    if len(raw)>MAX:
        raise ValueError("response exceeds bound")
    return capture(root,raw,query,dt.datetime.now(dt.timezone.utc).isoformat())

def self_test():
    raw=encoded({"totalHits":5,"foods":[{"fdcId":1,"dataType":"Branded","gtinUpc":"001234567890","ingredients":"WHEAT, SALT","foodNutrients":[{"unitName":"MG","value":12}]},{"fdcId":2,"dataType":"Branded","gtinUpc":123},{"fdcId":3,"dataType":"Foundation"}]})
    with tempfile.TemporaryDirectory() as d:
        root=Path(d)
        r=capture(root,raw,"fixture","fixture")
        assert (r["identified_products"],r["review_required_records"],r["barcode_source_strings"],r["ingredient_lists_present"])==(2,1,1,1)
        n=json.loads((root/"normalized"/(r["normalized_sha256"]+".json")).read_bytes())
        assert n["products"][0]["gtinUpc"]=="001234567890"
        assert n["products"][0]["foodNutrients"][0]["unitName"]=="MG"
        assert n["products"][1]["ingredients"] is None
        bad=b'{"error":"fixture"}'
        try:
            capture(root,bad,"fixture","fixture")
        except (KeyError,ValueError):
            assert (root/"raw"/(sha(bad)+".json")).exists()
        else:
            raise AssertionError("invalid response accepted")
        assert len(list((root/"receipts").glob("*.json")))==1
    print("FOOD_PASSPORT_SELF_TEST PASS")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    mode=p.add_mutually_exclusive_group(required=True)
    mode.add_argument("--self-test",action="store_true")
    mode.add_argument("--live")
    p.add_argument("--root",type=Path,default=ROOT)
    a=p.parse_args()
    if a.self_test:
        self_test()
        return
    q=a.live.strip()
    if not q or len(q)>100:
        p.error("query must be 1-100 characters")
    print(json.dumps(live(a.root,q),indent=2))

if __name__=="__main__":
    main()
