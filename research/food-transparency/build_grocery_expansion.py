#!/usr/bin/env python3
"""Bounded grocery catalog expansion using existing FDC evidence capture."""
import argparse
from datetime import datetime,timezone
import json,os,re
from pathlib import Path
import urllib.request,urllib.error,urllib.parse
from collections import Counter
from collect_fda import sha,encoded,write_once
from collect_food_passport import BASE,DOC,MAX,capture,normalize
from collect_regional_census import ROOT
from build_dietary_summary import render as render_diet,checked,require

HOME="bc99b7bbcbf5f77a82cd294a29b95f4d7275a632c6c796c398248ee940719c28"
EVIDENCE="9972ace89d9d3c965859150db3f6aa15f4b7741998db4574277351bf22043d5e"
DIET="df143d3feb46f0a8233079d243e49810813a34bbfdd37332b5b3bb5fb6633185"
QUERIES=("bread","milk","yogurt","cheese","pasta","rice","frozen pizza","chicken nuggets","potato chips","soft drink","salad dressing","baby food")
SIZE=100
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        raise ValueError("unexpected redirect")

def request(root,q,key):
    body=encoded({"query":q,"dataType":["Branded"],"pageSize":SIZE,"pageNumber":1})
    url=BASE+"?"+urllib.parse.urlencode({"api_key":key})
    req=urllib.request.Request(url,data=body,headers={"Content-Type":"application/json","Accept":"application/json","User-Agent":"EvercraftFoodTransparency/0.28"})
    with urllib.request.build_opener(NoRedirect()).open(req,timeout=60) as r:
        raw=r.read(MAX+1)
    require(0<len(raw)<=MAX,"response size bound")
    write_once(root/"raw"/(sha(raw)+".json"),raw)
    total,products,held=normalize(raw)
    require(len(products)+len(held)<=SIZE,"page size exceeded")
    return capture(root,raw,q,datetime.now(timezone.utc).isoformat())

def replay(root,r):
    rh=sha(encoded(r))
    require(json.loads(checked(root/"receipts"/(rh+".json"),rh))==r,"receipt mismatch")
    raw=checked(root/"raw"/(r["raw_sha256"]+".json"),r["raw_sha256"])
    total,products,held=normalize(raw)
    expected={"source":"USDA FoodData Central","query":r["query"],"raw_sha256":r["raw_sha256"],"products":products,"review_required":held}
    require(encoded(expected)==checked(root/"normalized"/(r["normalized_sha256"]+".json"),r["normalized_sha256"]),"normalized replay mismatch")
    require((total,len(products),len(held),len(products)+len(held))==(r["source_total_hits"],r["identified_products"],r["review_required_records"],r["records"]),"receipt count mismatch")
    return ([{**p,"receipt_sha256":rh,"raw_sha256":r["raw_sha256"],"source_query":r["query"]} for p in products],
            [{**p,"receipt_sha256":rh,"raw_sha256":r["raw_sha256"],"source_query":r["query"]} for p in held])

def expand(root,key):
    results=[];products=[];review=[];stop=False
    for q in QUERIES:
        if stop:
            results.append({"query":q,"status":"not_attempted_after_hold"})
            continue
        try:
            r=request(root,q,key)
            rows,held=replay(root,r)
            products.extend(rows);review.extend(held)
            results.append({"query":q,"status":"captured","receipt_sha256":sha(encoded(r)),"receipt":r})
        except urllib.error.HTTPError as e:
            results.append({"query":q,"status":"held","http_status":e.code})
            stop=True
        except (OSError,ValueError,KeyError,TypeError) as e:
            # Do not emit exception text containing a key-bearing URL.
            results.append({"query":q,"status":"held","error_type":type(e).__name__})
            stop=True
        print("GROCERY "+q+" "+results[-1]["status"],file=__import__("sys").stderr,flush=True)
    return {"schema":"evercraft.food-transparency.grocery-expansion.v1","page_size":SIZE,"page_number":1,"queries":results,"products":products,"review":review,"publication":"held","scope":"Bounded keyword search observations, not representative retail shelf coverage, sales, current labels or verified UPC identities."}

def merge(doc,batch):
    rows=doc["products"]+batch["products"]
    # Preserve repeated observations and potential differences, never choose a
    # definitive formulation by barcode or silently collapse source records.
    ids=Counter(p["fdcId"] for p in rows)
    gtins=Counter(p["gtinUpc"] for p in rows if isinstance(p.get("gtinUpc"),str) and re.fullmatch(r"[0-9]{8}|[0-9]{12,14}",p["gtinUpc"]))
    doc["products"]=rows
    doc["product_sources"]+= [{"receipt_sha256":s["receipt_sha256"],**s["receipt"]} for s in batch["queries"] if s["status"]=="captured"]
    doc["product_scope"]="Bounded USDA keyword searches; repeated observations retained. Not representative of purchases; verify current physical labels."
    doc["grocery_coverage"]={"observations":len(rows),"distinct_fdc_ids":len(ids),"repeated_fdc_observations":len(rows)-len(ids),"distinct_source_barcode_strings":len(gtins),"ingredient_declarations":sum(isinstance(p.get("ingredients"),str) and bool(p["ingredients"].strip()) for p in rows),"review_required":len(batch["review"]),"batch_queries":[{k:v for k,v in s.items() if k!="receipt"} for s in batch["queries"]],"scope":batch["scope"],"review":batch["review"]}
    return doc

SECTION=r"""<div id="grocery-stats" class="grid"></div><p class="warn">Repeated FDC observations are retained, not treated as additional unique foods. Barcode strings and declarations are as reported by USDA; verify the physical package for current ingredients and allergens.</p><details><summary>Catalog coverage and acquisition status</summary><pre id="grocery-lineage"></pre></details>"""
JS=r"""<script>(()=>{const G=JSON.parse(document.getElementById("data").textContent).grocery_coverage,e=x=>document.getElementById(x);for(const [v,k] of [[G.observations,"Product observations"],[G.distinct_fdc_ids,"Distinct FDC identifiers"],[G.ingredient_declarations,"Label observations with ingredients"],[G.distinct_source_barcode_strings,"Distinct reported barcode strings"]]){const c=document.createElement("div"),b=document.createElement("div"),p=document.createElement("p");c.className="card";b.className="big";b.textContent=v.toLocaleString();p.textContent=k;c.append(b,p);e("grocery-stats").append(c)}e("grocery-lineage").textContent=JSON.stringify(G,null,2)})();</script>"""

def render(doc):
    h=render_diet(doc).decode()
    tag='<input id="q" placeholder="Search foods, barcodes or ingredients"'
    require(h.count(tag)==1 and h.count("</html>")==1,"consumer template mismatch")
    return h.replace(tag,SECTION+tag).replace("</html>",JS+"</html>").encode()

def self_test():
    a={"fdcId":1,"gtinUpc":"000123456789","ingredients":"MILK"}
    b={"fdcId":2,"gtinUpc":"000123456789","ingredients":None}
    d=merge({"products":[a],"product_sources":[]},{"products":[a,b],"review":[],"queries":[],"scope":"fixture"})
    g=d["grocery_coverage"]
    require((g["observations"],g["distinct_fdc_ids"],g["repeated_fdc_observations"],g["distinct_source_barcode_strings"],g["ingredient_declarations"])==(3,2,1,1,2),"observation count fixture")
    require(len(QUERIES)==12 and len(set(QUERIES))==12,"request budget")
    require(b'id="grocery-stats"' in render({"grocery_coverage":{}}),"missing coverage view")
    print("FOOD_GROCERY_EXPANSION_SELF_TEST PASS")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--root",type=Path,default=ROOT);p.add_argument("--self-test",action="store_true");a=p.parse_args()
    if a.self_test:self_test();return
    old=a.root/"consumer"/HOME
    html=checked(old/"index.html",HOME);doc=json.loads(checked(old/"evidence.json",EVIDENCE))
    tag=b'<script id="data" type="application/json">'
    require(html.count(tag)==1 and encoded(json.loads(html.split(tag,1)[1].split(b"</script>",1)[0]))==encoded(doc),"prior consumer evidence mismatch")
    receipt=json.loads(checked(a.root/"dietary-summary"/"receipts"/(DIET+".json"),DIET))
    require(receipt==doc["dietary_summary"] and doc["dietary_receipt_sha256"]==DIET,"dietary receipt mismatch")
    key=os.environ.get("FDC_API_KEY") or "DEMO_KEY"
    batch=expand(a.root/"products",key)
    b=encoded(batch);rh=sha(b);write_once(a.root/"grocery-expansion"/"receipts"/(rh+".json"),b)
    require(any(s["status"]=="captured" for s in batch["queries"]),"all grocery acquisitions held; batch receipt "+rh)
    doc=merge(doc,batch);doc["grocery_receipt_sha256"]=rh
    page=render(doc);h=sha(page);e=encoded(doc);out=a.root/"consumer"/h/"index.html"
    require(len(page)<=96*1024*1024 and len(e)<=192*1024*1024,"output bound")
    write_once(out,page);write_once(out.parent/"evidence.json",e)
    print(json.dumps({"status":"local_consumer_grocery_expanded","path":str(out),"html_sha256":h,"evidence_sha256":sha(e),"batch_receipt_sha256":rh,"queries":[{"query":s["query"],"status":s["status"],"records":s.get("receipt",{}).get("records"),"http_status":s.get("http_status")} for s in batch["queries"]],"coverage":{k:v for k,v in doc["grocery_coverage"].items() if k not in ("batch_queries","review")},"publication":"held","runtime_dispatched":False},indent=2))
if __name__=="__main__":main()
