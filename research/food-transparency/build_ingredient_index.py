#!/usr/bin/env python3
"""Ingredient-label phrase explorer, not chemical identification or risk scoring."""
import argparse
import json
import os
from pathlib import Path
import re
import tempfile
from collections import defaultdict
from collect_fda import sha, encoded, write_once
from collect_food_passport import ROOT, capture
from build_food_passport import load, HEX

def phrases(label):
    """Split top-level separators conservatively; preserve decimals and full labels."""
    if not isinstance(label,str) or not label.strip():
        return [],"missing"
    stack=[]
    parts=[]
    start=0
    closing={")":"(","]":"[","}":"{"}
    for i,c in enumerate(label):
        if c in "([{":
            stack.append(c)
        elif c in closing:
            if not stack or stack.pop()!=closing[c]:
                return [],"unbalanced_delimiters"
        elif c=="," and not stack:
            # Decimal commas such as 69,6% are not ingredient separators.
            if i>0 and i+1<len(label) and label[i-1].isdigit() and label[i+1].isdigit():
                continue
            if label[start:i].strip():
                parts.append(label[start:i].strip())
            start=i+1
        elif c=="." and not stack and re.match(
            r"\s*(?:Vitamin E\s*\(|Vitamins and Minerals\s*:|Contains\s+\d|May Contain\b)",
            label[i+1:], re.I):
            # Known label section boundaries, including missing whitespace.
            if label[start:i+1].strip():
                parts.append(label[start:i+1].strip())
            start=i+1
    if stack:
        return [],"unbalanced_delimiters"
    if label[start:].strip():
        parts.append(label[start:].strip())
    return parts,"parsed" if parts else "missing"

def key(s):
    return " ".join(s.casefold().split()).rstrip(".").strip()

def index(data):
    entries=defaultdict(list)
    products=[]
    for i,p in enumerate(data["products"]):
        segments,status=phrases(p.get("ingredients"))
        products.append({"fdcId":p["fdcId"],"description":p.get("description"),
          "brand":p.get("brandName") or p.get("brandOwner"),"ingredients":p.get("ingredients"),
          "receipt_sha256":p["receipt_sha256"],"row_sha256":p["source_row_sha256"],
          "raw_sha256":p["raw_sha256"],"source_row_index":p["source_row_index"],"parse_status":status})
        by_key=defaultdict(set)
        for s in segments:
            by_key[key(s)].add(s)
        for k,variants in by_key.items():
            entries[k].append({"product":i,"variants":sorted(variants)})
    return {"products":products,"phrases":[{"key":k,"observations":v,"distinct_fdc_ids":len({products[r["product"]]["fdcId"] for r in v})} for k,v in sorted(entries.items())],
      "source_review_count":len(data["review"]),"sources":data["sources"]}

HTML=r"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ingredient Intelligence | Evercraft</title><style>
:root{color-scheme:dark;--bg:#101b17;--panel:#192923;--line:#40534a;--gold:#e7c589;--muted:#b8c6ba}*{box-sizing:border-box}body{background:var(--bg);color:#f2f4ed;font:16px/1.55 system-ui,sans-serif;margin:0}main{max-width:1300px;margin:auto;padding:clamp(16px,3vw,44px)}h1{font:clamp(2.5rem,6vw,5rem)/1 Georgia,serif;margin:12px 0}h2{font:1.6rem Georgia,serif}p{color:var(--muted)}a,summary,.kicker{color:var(--gold)}.kicker{font-size:.76rem;text-transform:uppercase;letter-spacing:.14em}.metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:24px 0}.metric,section,aside{background:var(--panel);border:1px solid var(--line);padding:18px;border-radius:12px}.metric strong{display:block;color:var(--gold);font:2rem Georgia,serif}label{display:block;color:var(--muted)}input,button{font:inherit;background:var(--bg);color:#f2f4ed;border:1px solid #718979;border-radius:8px;padding:12px}input{width:100%;margin:8px 0 18px}button{cursor:pointer}button.item{display:block;text-align:left;width:100%;margin:7px 0;overflow-wrap:anywhere;border-color:var(--line)}button[aria-pressed=true]{border-color:var(--gold)}button:disabled{opacity:.5}.workspace{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);gap:14px;align-items:start}aside{position:sticky;top:12px;max-height:90vh;overflow:auto}details{margin:14px 0;border-top:1px solid var(--line);padding-top:12px}summary{cursor:pointer}dd{margin:0;overflow-wrap:anywhere;white-space:pre-wrap}dt{font-size:.8rem;color:var(--muted);margin-top:10px}.paging{display:flex;gap:10px;align-items:center;margin:12px 0}@media(max-width:800px){.workspace{grid-template-columns:1fr}aside{position:static;max-height:none}}
</style></head><body><main><header><div class="kicker">Evercraft / American Food Transparency / research preview</div><h1>Ingredient Intelligence</h1><p>Explore phrases from USDA-reported ingredient labels and trace them back to product observations. This is a label-text index, not a chemical encyclopedia, exposure measurement or safety assessment. Nested ingredients and decimal commas remain intact; selected label section boundaries are separated. Parsing is heuristic, and names are not resolved to chemical identities.</p><div class="metrics" id="metrics"></div><p id="nav"></p></header>
<label for="q">Search ingredient label phrases</label><input id="q" type="search" maxlength="200" placeholder="Try sugar, salt or wheat"><div class="workspace"><section><p id="count" aria-live="polite"></p><div class="paging"><button id="prev">Previous</button><span id="page"></span><button id="next">Next</button></div><div id="list"></div></section><aside id="detail"><h2>Label evidence</h2><p>Select a phrase.</p></aside></div><details><summary>Coverage and unresolved labels</summary><div id="review"></div></details><p>Counts describe only the captured sample, not prevalence in America's food supply. Missing matches never establish ingredient or allergen absence. Publication held.</p></main><script type="application/json" id="data"><!--PAYLOAD--></script>
<script>
"use strict";
const D=JSON.parse(document.getElementById("data").textContent),$=id=>document.getElementById(id),el=(t,v)=>{const n=document.createElement(t);if(v!==undefined)n.textContent=v;return n;};
const show=v=>v===null||v===undefined||v===""?"Not provided":String(v);
function field(dl,k,v){dl.append(el("dt",k),el("dd",show(v)));}
for(const [k,v] of [["Label observations",D.products.length],["Indexed phrases",D.phrases.length],["Unparsed labels",D.products.filter(p=>p.parse_status!=="parsed").length],["Source searches",D.sources.length]]){const d=el("div");d.className="metric";d.append(el("strong",v),el("span",k));$("metrics").append(d);}
if(D.passportHref){const a=el("a","Open Food Passport");a.href=D.passportHref;$("nav").append(a," · ");}
const a=el("a","USDA FoodData Central");a.href="https://fdc.nal.usda.gov/";$("nav").append(a);
for(const r of D.sources){const dl=el("dl");field(dl,"Source query",r.query);field(dl,"Captured rows",r.records);field(dl,"Retrieved UTC",r.retrieved_at_utc);field(dl,"Receipt SHA-256",r.receipt_sha256);$("review").append(dl);}
$("review").append(el("p","Unresolved source product rows: "+D.source_review_count));
for(const p of D.products.filter(p=>p.parse_status!=="parsed")){const dl=el("dl");field(dl,"FDC ID",p.fdcId);field(dl,"Parse status",p.parse_status);field(dl,"Original label",p.ingredients);field(dl,"Raw evidence SHA-256",p.raw_sha256);field(dl,"Source row index",p.source_row_index);$("review").append(dl);}
function inspect(r){const d=$("detail");d.replaceChildren(el("h2",r.key),el("p",r.observations.length+" matching observations · "+r.distinct_fdc_ids+" distinct FDC IDs in this sample."));for(const hit of r.observations){const p=D.products[hit.product],box=el("details");box.append(el("summary",show(p.description)+" · FDC "+p.fdcId));const dl=el("dl");for(const [k,v] of [["Reported brand",p.brand],["Matched label phrase",hit.variants.join(" / ")],["Full original ingredient label",p.ingredients],["Receipt SHA-256",p.receipt_sha256],["Raw SHA-256",p.raw_sha256],["Source row index",p.source_row_index],["Source row SHA-256",p.row_sha256]])field(dl,k,v);const link=el("a","USDA source record");link.href="https://fdc.nal.usda.gov/food-details/"+encodeURIComponent(p.fdcId)+"/nutrients";box.append(dl,link);d.append(box);}}
let hits=[],page=0,chosen=null;const size=30;
function draw(){const pages=Math.max(1,Math.ceil(hits.length/size));$("count").textContent=hits.length+" matching label phrases";$("page").textContent="Page "+(page+1)+" of "+pages;$("prev").disabled=page===0;$("next").disabled=page+1>=pages;$("list").replaceChildren();for(const r of hits.slice(page*size,(page+1)*size)){const b=el("button",r.key+" · "+r.distinct_fdc_ids+" FDC IDs");b.className="item";b.setAttribute("aria-pressed",String(chosen===r));b.onclick=()=>{chosen=r;inspect(r);for(const n of $("list").children)n.setAttribute("aria-pressed",String(n===b));if(matchMedia("(max-width:800px)").matches)$("detail").scrollIntoView({block:"start"});};$("list").append(b);}}
function filter(){const q=$("q").value.trim().toLowerCase();hits=D.phrases.filter(r=>r.key.includes(q));page=0;chosen=null;$("detail").replaceChildren(el("h2","Label evidence"),el("p","Select a matching phrase."));draw();}
$("prev").onclick=()=>{page--;draw();};$("next").onclick=()=>{page++;draw();};$("q").addEventListener("input",filter);filter();
</script></body></html>"""

def render(data):
    return HTML.replace("<!--PAYLOAD-->",json.dumps(data,ensure_ascii=True,separators=(",",":")).replace("<",r"\u003c"),1).encode()

def self_test():
    assert phrases("SUGAR, FLOUR (WHEAT, MALTED BARLEY), SALT")==(["SUGAR","FLOUR (WHEAT, MALTED BARLEY)","SALT"],"parsed")
    assert phrases("SUGAR, FLOUR (WHEAT")[1]=="unbalanced_delimiters"
    assert phrases(None)[1]=="missing"
    assert phrases("Cereals 69,6% [WHEAT 47%, OATS 6,3%], whole MILK 0,8%, salt")[0]==["Cereals 69,6% [WHEAT 47%, OATS 6,3%]","whole MILK 0,8%","salt"]
    assert phrases("Tripotassium Phosphate. Vitamin E (mixed tocopherols) Added to Preserve Freshness.Vitamins and Minerals: Calcium Carbonate, Iron")[0]==["Tripotassium Phosphate.","Vitamin E (mixed tocopherols) Added to Preserve Freshness.","Vitamins and Minerals: Calcium Carbonate","Iron"]
    assert key("SALT.")==key("salt")
    with tempfile.TemporaryDirectory() as d:
        root=Path(d)
        raw=encoded({"totalHits":2,"foods":[{"fdcId":1,"dataType":"Branded","ingredients":"SALT, salt, FLOUR (WHEAT, MALTED BARLEY)"},{"fdcId":2,"dataType":"Branded","ingredients":"</script><script>bad()</script>, SALT"}]})
        r=capture(root,raw,"fixture","fixture")
        doc=index(load(root,[r["normalized_sha256"]]))
        salt=next(p for p in doc["phrases"] if p["key"]=="salt")
        assert salt["distinct_fdc_ids"]==2 and len(salt["observations"])==2
        assert not any(p["key"]=="malted barley" for p in doc["phrases"])
        page=render(doc)
        assert b"</script><script>bad()</script>" not in page
    print("FOOD_INGREDIENT_INDEX_SELF_TEST PASS")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test",action="store_true")
    p.add_argument("--root",type=Path,default=ROOT)
    p.add_argument("--normalized-sha",action="append",default=[])
    p.add_argument("--passport-html-sha")
    a=p.parse_args()
    if a.self_test:
        self_test()
        return
    if not a.normalized_sha or len(set(a.normalized_sha))!=len(a.normalized_sha):
        p.error("provide distinct normalized SHA values")
    data=index(load(a.root,a.normalized_sha))
    if a.passport_html_sha:
        h=a.passport_html_sha
        if not HEX.fullmatch(h):
            raise ValueError("invalid passport digest")
        path=a.root/"explorer"/h/"index.html"
        if sha(path.read_bytes())!=h:
            raise ValueError("passport hash mismatch")
        data["passportHref"]="../../explorer/"+h+"/index.html"
    page=render(data)
    h=sha(page)
    path=a.root/"ingredients"/h/"index.html"
    write_once(path,page)
    print(json.dumps({"status":"ingredient_label_explorer_built","observations":len(data["products"]),"distinct_label_phrases":len(data["phrases"]),"unparsed_labels":sum(p["parse_status"]!="parsed" for p in data["products"]),"html_sha256":h,"path":str(path),"publication":"held"},indent=2))

if __name__=="__main__":
    main()
