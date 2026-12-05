#!/usr/bin/env python3
"""Offline Food Passport browser with verified source observations."""
import argparse
import html
import json
import os
from pathlib import Path
import re
import tempfile
from collect_fda import sha, encoded, write_once
from collect_food_passport import ROOT, normalize, capture

HEX=re.compile(r"[a-f0-9]{64}")

def verified(root,kind,digest):
    if not isinstance(digest,str) or not HEX.fullmatch(digest):
        raise ValueError("invalid digest")
    b=(root/kind/(digest+".json")).read_bytes()
    if sha(b)!=digest:
        raise ValueError("evidence mismatch: "+kind)
    return json.loads(b),b

def load(root,digests):
    selected={}
    for f in (root/"receipts").glob("*.json"):
        r,_=verified(root,"receipts",f.stem)
        n=r.get("normalized_sha256")
        if n in digests and r.get("mission")=="FOOD-TRANSPARENCY-001" and r.get("lane")=="food-passport":
            candidate=(r["retrieved_at_utc"],f.stem,r)
            if n not in selected or candidate[:2]>selected[n][:2]:
                selected[n]=candidate
    if set(selected)!=set(digests):
        raise ValueError("requested product receipts missing")
    sources=[]
    rows=[]
    review=[]
    for n in digests:
        _,receipt_sha,r=selected[n]
        doc,_=verified(root,"normalized",n)
        _,raw=verified(root,"raw",r["raw_sha256"])
        total,pending,held=normalize(raw)
        expected={"source":"USDA FoodData Central","query":r["query"],"raw_sha256":r["raw_sha256"],"products":pending,"review_required":held}
        if doc!=expected or total!=r["source_total_hits"] or len(pending)!=r["identified_products"] or len(held)!=r["review_required_records"] or len(pending)+len(held)!=r["records"]:
            raise ValueError("receipt and source mismatch")
        sources.append({"receipt_sha256":receipt_sha,**r})
        for group,target in ((pending,rows),(held,review)):
            for p in group:
                target.append({**p,"source_query":r["query"],"receipt_sha256":receipt_sha,"raw_sha256":r["raw_sha256"]})
    return {"sources":sources,"products":rows,"review":review}

HTML=r"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Food Passport | Evercraft</title><style>
:root{color-scheme:dark;--bg:#101b17;--panel:#192923;--line:#40534a;--gold:#e7c589;--muted:#b8c6ba}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:#f2f4ed;font:15px/1.55 system-ui,sans-serif}main{max-width:1350px;margin:auto;padding:clamp(16px,3vw,42px)}h1{font:clamp(2.6rem,6vw,5rem)/1 Georgia,serif;margin:12px 0}h2{font:1.65rem Georgia,serif}h3{color:var(--gold)}a,summary{color:var(--gold)}.kicker{color:var(--gold);letter-spacing:.14em;text-transform:uppercase;font-size:.76rem}p{color:var(--muted)}.metrics,.controls{display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:12px;margin:24px 0}.metric,aside,.results{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:16px}.metric strong{display:block;font:2rem Georgia,serif;color:var(--gold)}label{display:flex;flex-direction:column;gap:5px;color:var(--muted)}input,select,button{font:inherit;padding:11px;border-radius:7px;background:#101b17;border:1px solid #718979;color:#f2f4ed}button{cursor:pointer}.workspace{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.3fr);gap:15px;align-items:start}.record{display:block;text-align:left;width:100%;margin:7px 0;background:transparent;border-color:var(--line);overflow-wrap:anywhere}.record b{display:block}.record small{color:var(--muted)}.record[aria-pressed=true]{border-color:var(--gold)}aside{position:sticky;top:10px;max-height:90vh;overflow:auto}dt{font-size:.8rem;color:var(--muted);margin-top:12px}dd{margin:0;overflow-wrap:anywhere;white-space:pre-wrap}td,th{padding:8px;text-align:left;border-bottom:1px solid var(--line)}table{border-collapse:collapse;width:100%;overflow-wrap:anywhere}details{margin:20px 0}summary{cursor:pointer}@media(max-width:850px){.workspace{grid-template-columns:1fr}aside{position:static;max-height:none}}
</style></head><body><main><header><div class="kicker">Evercraft / American Food Transparency / Local research</div><h1>Food Passport</h1><p>Look inside reported grocery product records: ingredients, brand information, nutrition and label history metadata. A bounded USDA snapshot, not a complete catalog. Check the current physical label for ingredients and allergens.</p><div class="metrics" id="metrics"></div><p><a href="https://fdc.nal.usda.gov/">USDA FoodData Central</a> <span id="archiveLink"></span></p></header>
<div class="controls"><label>Product, brand or ingredient<input id="q" type="search" maxlength="200"></label><label>Exact source barcode<input id="barcode" type="text" inputmode="numeric" maxlength="14"></label><label>Source search<select id="query"><option value="">All captured searches</option></select></label></div>
<div class="workspace"><section class="results"><p id="count" aria-live="polite"></p><div id="list"></div></section><aside id="detail"><h2>Product details</h2><p>Select an observation to view its reported ingredients and evidence.</p></aside></div><details><summary>Source coverage and evidence review</summary><div id="sources"></div><div id="review"></div></details><p>Reported barcode strings are not independently verified. No inferred allergen absence, health score or recall clearance. Publication held.</p></main>
<script type="application/json" id="payload"><!--PAYLOAD--></script><script>
"use strict";
const D=JSON.parse(document.getElementById("payload").textContent),$=id=>document.getElementById(id),el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const show=v=>v===null||v===undefined||v===""?"Not provided":String(v);
function field(dl,k,v){dl.append(el("dt",k),el("dd",show(v)));}
for(const [label,value] of [["Captured observations",D.products.length],["Distinct FDC IDs",new Set(D.products.map(p=>p.fdcId)).size],["Source barcode strings",D.products.filter(p=>p.barcode_status==="source_string_present").length],["Source searches",D.sources.length]]){const d=el("div");d.className="metric";d.append(el("strong",value),el("span",label));$("metrics").append(d);}
if(D.archiveHref){const a=el("a","Open FDA Recall Archive (separate evidence)");a.href=D.archiveHref;$("archiveLink").append(" · ",a);}
for(const q of [...new Set(D.sources.map(r=>r.query))]){const o=el("option",q);o.value=q;$("query").append(o);}
for(const r of D.sources){const dl=el("dl");for(const [k,v] of [["Query",r.query],["Source-reported search hits (not collected)",r.source_total_hits],["Captured rows",r.records],["Retrieved UTC",r.retrieved_at_utc],["Receipt SHA-256",r.receipt_sha256],["Raw SHA-256",r.raw_sha256],["Normalized SHA-256",r.normalized_sha256]])field(dl,k,v);$("sources").append(dl);}
for(const r of D.review){const dl=el("dl");field(dl,"Unresolved source row",r.source_row_index);field(dl,"Description",r.description);field(dl,"Source receipt",r.receipt_sha256);$("review").append(dl);}
function inspect(p){const detail=$("detail");detail.replaceChildren(el("h2",show(p.description)),el("p","USDA-reported branded food observation. Not independently verified against today's package."));const dl=el("dl");
for(const [k,v] of [["FDC ID",p.fdcId],["Brand",p.brandName],["Reported brand owner",p.brandOwner],["Barcode as reported",p.gtinUpc],["Barcode status",p.barcode_status],["Market country",p.marketCountry],["Ingredient list as reported",p.ingredients],["Serving size",p.servingSize==null?"Not provided":show(p.servingSize)+" "+show(p.servingSizeUnit)],["Household serving",p.householdServingFullText],["Publication date",p.publicationDate],["Modification date",p.modifiedDate]])field(dl,k,v);detail.append(dl,el("h3","Reported nutrient values"),el("p","Values and units from the USDA search response. Do not assume these values are per labeled serving."));
if(Array.isArray(p.foodNutrients)&&p.foodNutrients.length){const table=el("table"),head=el("tr");for(const v of ["Nutrient","Value","Unit"])head.append(el("th",v));table.append(head);for(const n of p.foodNutrients){if(!n||typeof n!=="object")continue;const tr=el("tr");for(const v of [n.nutrientName,n.value,n.unitName])tr.append(el("td",show(v)));table.append(tr);}detail.append(table);}else detail.append(el("p","Not provided."));
const link=el("a","View USDA source record");link.href="https://fdc.nal.usda.gov/food-details/"+encodeURIComponent(p.fdcId)+"/nutrients";detail.append(el("h3","Evidence"),link);const proof=el("dl");for(const [k,v] of [["Source query",p.source_query],["Receipt SHA-256",p.receipt_sha256],["Raw SHA-256",p.raw_sha256],["Source row index",p.source_row_index],["Source row SHA-256",p.source_row_sha256]])field(proof,k,v);detail.append(proof);}
function filter(){const q=$("q").value.trim().toLowerCase(),b=$("barcode").value.trim(),s=$("query").value;const hits=D.products.filter(p=>(!s||p.source_query===s)&&(!b||(p.barcode_status==="source_string_present"&&p.gtinUpc===b))&&(!q||[p.description,p.brandName,p.brandOwner,p.ingredients,String(p.fdcId)].map(v=>String(v||"").toLowerCase()).join(" ").includes(q)));$("count").textContent=hits.length+" matching observations (not necessarily distinct products)";$("list").replaceChildren();$("detail").replaceChildren(el("h2","Product details"),el("p","Select a matching observation."));for(const p of hits){const btn=el("button");btn.className="record";btn.setAttribute("aria-pressed","false");btn.append(el("b",show(p.description)),el("small",[p.brandName||p.brandOwner,p.gtinUpc,"FDC "+p.fdcId].map(show).join(" · ")));btn.onclick=()=>{inspect(p);for(const e of $("list").children)e.setAttribute("aria-pressed",String(e===btn));if(matchMedia("(max-width:850px)").matches)$("detail").scrollIntoView({block:"start"});};$("list").append(btn);}}
for(const id of ["q","barcode"])$(id).addEventListener("input",filter);$("query").addEventListener("change",filter);filter();
</script></body></html>"""

def render(data):
    return HTML.replace("<!--PAYLOAD-->",json.dumps(data,ensure_ascii=True,separators=(",",":")).replace("<",r"\u003c"),1).encode()

def self_test():
    with tempfile.TemporaryDirectory() as d:
        root=Path(d)
        raw=encoded({"totalHits":1,"foods":[{"fdcId":42,"dataType":"Branded","gtinUpc":"001234567890","description":"</script><script>bad()</script>","ingredients":"WHEAT"}]})
        r=capture(root,raw,"fixture","fixture")
        data=load(root,[r["normalized_sha256"]])
        assert data["products"][0]["gtinUpc"]=="001234567890"
        page=render(data)
        assert b"</script><script>bad()</script>" not in page
        assert json.loads(page.split(b'id="payload">',1)[1].split(b"</script>",1)[0])==data
        (root/"raw"/(r["raw_sha256"]+".json")).write_bytes(b"tampered")
        try:
            load(root,[r["normalized_sha256"]])
        except ValueError:
            pass
        else:
            raise AssertionError("tampered evidence accepted")
    print("FOOD_PASSPORT_EXPLORER_SELF_TEST PASS")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test",action="store_true")
    p.add_argument("--root",type=Path,default=ROOT)
    p.add_argument("--normalized-sha",action="append",default=[])
    p.add_argument("--archive-html-sha")
    a=p.parse_args()
    if a.self_test:
        self_test()
        return
    if not a.normalized_sha or len(set(a.normalized_sha))!=len(a.normalized_sha):
        p.error("provide distinct normalized SHA values")
    data=load(a.root,a.normalized_sha)
    if a.archive_html_sha:
        h=a.archive_html_sha
        if not HEX.fullmatch(h):
            raise ValueError("invalid archive HTML digest")
        archive=a.root.parent/"archive"/"explorer"/h/"index.html"
        if sha(archive.read_bytes())!=h:
            raise ValueError("archive HTML hash mismatch")
        data["archiveHref"]="../../../archive/explorer/"+h+"/index.html"
    page=render(data)
    h=sha(page)
    path=a.root/"explorer"/h/"index.html"
    write_once(path,page)
    print(json.dumps({"status":"local_food_passport_built","observations":len(data["products"]),"distinct_fdc_ids":len({r["fdcId"] for r in data["products"]}),"review_required":len(data["review"]),"html_sha256":h,"path":str(path),"publication":"held"},indent=2))

if __name__=="__main__":
    main()
