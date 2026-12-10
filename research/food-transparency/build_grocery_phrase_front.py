#!/usr/bin/env python3
"""Offline label phrase evidence index for the expanded grocery catalog."""
import argparse
from collections import Counter, defaultdict
import json
import os
from pathlib import Path
from collect_fda import sha, encoded, write_once
from collect_regional_census import ROOT
from build_grocery_expansion import render as render_grocery, replay, checked, require
from build_ingredient_index import phrases, key

HOME="5a14af04a7de12ac3f6bf85214aa66685979a93764ac873c67bdd42415cd9f76"
EVIDENCE="38715087e3d2f6049778250867df6d3c32872a0fdaa2fc39287f51ba69b2d83d"
BATCH="f58b535a579b9b86fd686d6c9364a05b83ffd1b770d3a30737be70c141406352"

def load(root):
    old=root/"consumer"/HOME
    html=checked(old/"index.html",HOME)
    doc=json.loads(checked(old/"evidence.json",EVIDENCE))
    tag=b'<script id="data" type="application/json">'
    require(html.count(tag)==1 and encoded(json.loads(html.split(tag,1)[1].split(b"</script>",1)[0]))==encoded(doc),"consumer evidence mismatch")
    batch=json.loads(checked(root/"grocery-expansion"/"receipts"/(BATCH+".json"),BATCH))
    require(doc["grocery_receipt_sha256"]==BATCH and batch["products"]==doc["products"][50:],"batch mismatch")
    require(batch["review"]==doc["grocery_coverage"]["review"],"held records mismatch")
    all_rows={}
    for src in doc["product_sources"]:
        r=dict(src);rh=r.pop("receipt_sha256")
        require(sha(encoded(r))==rh,"source receipt digest mismatch")
        rows,held=replay(root/"products",r)
        require(not held,"unexpected source review")
        for row in rows:
            locator=(rh,row["source_row_index"])
            require(locator not in all_rows,"duplicate source locator")
            all_rows[locator]=row
    require(len(all_rows)==1050==len(doc["products"]),"source coverage mismatch")
    for p in doc["products"]:
        locator=(p["receipt_sha256"],p["source_row_index"])
        require(locator in all_rows,"missing source row")
        row=all_rows.pop(locator)
        require(all(k in row and encoded(v)==encoded(row[k]) for k,v in p.items()),"product projection mismatch")
    require(not all_rows,"omitted source rows")
    return doc

def analyze(doc):
    products=doc["products"]
    queries={s["receipt_sha256"]:s["query"] for s in doc["product_sources"]}
    entries=defaultdict(list); held=[]; coverage=defaultdict(Counter)
    for i,p in enumerate(products):
        query=queries[p["receipt_sha256"]]
        segments,status=phrases(p.get("ingredients"))
        coverage[query][status]+=1
        if status!="parsed":
            held.append({"product":i,"status":status,"query":query})
            continue
        variants=defaultdict(set)
        for s in segments:
            k=key(s)
            if k:variants[k].add(s)
        for k,v in variants.items():
            entries[k].append({"product":i,"query":query,"variants":sorted(v)})
    catalog=[{"phrase":k,"hits":v,"observations":len(v),"distinct_fdc_ids":len({products[h["product"]]["fdcId"] for h in v})} for k,v in sorted(entries.items(),key=lambda kv:(-len(kv[1]),kv[0]))]
    return {"schema":"evercraft.food-transparency.grocery-phrase-index.v1","product_observations":len(products),
      "parsed_labels":len(products)-len(held),"held_labels":held,"distinct_phrases":len(catalog),
      "phrase_product_links":sum(x["observations"] for x in catalog),
      "query_coverage":{q:dict(c) for q,c in sorted(coverage.items())},"phrases":catalog,
      "limits":["Top-level label phrases, not resolved chemical identities. Nested ingredients remain intact.",
      "Keyword searches are overlapping selection mechanisms, not representative grocery categories.",
      "Counts describe captured observations only, not sales, national prevalence, ingredient quantities or exposure.",
      "Unbalanced labels are held, not repaired or discarded. Missing matches do not prove absence.",
      "All original labels remain searchable in the product catalog. No health, safety or regulatory inference."],
      "source_batch_sha256":BATCH}

SECTION=r"""<section id="phrase-lab"><h2>Investigate ingredient declarations</h2><p>Search indexed label phrases and inspect the products where they occur. This is a conservative text index, not a chemical identification system.</p><div class="grid" id="il-stats"></div><label>Source keyword search <select id="il-query"></select></label><p><label>Find a phrase <input id="il-search" placeholder="citric acid, sugar, salt, flour"></label></p><p id="il-count"></p><div id="il-list"></div><button id="il-prev">Previous</button> <button id="il-next">Next</button><div class="card" id="il-detail"></div><details><summary>Labels requiring parser review</summary><div id="il-held"></div></details><details><summary>Method and coverage</summary><pre id="il-method"></pre></details><button id="il-export">Export selected phrase evidence</button></section>"""
JS=r"""<script>(()=>{"use strict";const D=JSON.parse(document.getElementById("data").textContent),I=D.grocery_phrase_index,e=x=>document.getElementById(x),n=(t,v)=>{const z=document.createElement(t);z.textContent=v;return z},fmt=x=>x.toLocaleString("en-US");function card(v,k){const c=n("div","");c.className="card";const b=n("div",fmt(v));b.className="big";c.append(b,n("p",k));return c}for(const [v,k] of [[I.product_observations,"Product observations"],[I.parsed_labels,"Structurally parsed labels"],[I.distinct_phrases,"Distinct normalized phrases"],[I.phrase_product_links,"Phrase-to-product links"],[I.held_labels.length,"Labels held for review"]])e("il-stats").append(card(v,k));const all=n("option","All source searches");all.value="";e("il-query").append(all);for(const q of Object.keys(I.query_coverage)){const o=n("option",q);o.value=q;e("il-query").append(o)}let rows=[],page=0,chosen=null,detailPage=0;function labelBox(p,h){const box=n("details","");box.append(n("summary",(p.description||"Unnamed")+" · FDC "+p.fdcId),n("p","Source search: "+h.query),n("p",h.variants?h.variants.join(" / "):h.status),n("p",p.ingredients||"Not provided"));const a=n("a","Original USDA record");a.href="https://fdc.nal.usda.gov/food-details/"+encodeURIComponent(p.fdcId)+"/nutrients";box.append(a,n("pre",JSON.stringify({receipt_sha256:p.receipt_sha256,raw_sha256:p.raw_sha256,source_row_index:p.source_row_index,source_row_sha256:p.source_row_sha256},null,2)));return box}function detail(){const out=e("il-detail");out.replaceChildren();e("il-export").disabled=!chosen;if(!chosen){out.append(n("p","Select an ingredient phrase."));return}out.append(n("h3",chosen.phrase),n("p",fmt(chosen.hits.length)+" matching product observations in this scope; not national prevalence."));for(const h of chosen.hits.slice(detailPage*20,detailPage*20+20))out.append(labelBox(D.products[h.product],h));const p=n("button","Previous products"),q=n("button","Next products");p.disabled=detailPage===0;q.disabled=(detailPage+1)*20>=chosen.hits.length;p.onclick=()=>{detailPage--;detail()};q.onclick=()=>{detailPage++;detail()};out.append(p," ",q,n("p","Product page "+(detailPage+1)+" of "+Math.ceil(chosen.hits.length/20)))}function draw(){e("il-list").replaceChildren();e("il-count").textContent=fmt(rows.length)+" matching phrases · page "+(page+1)+" of "+Math.max(1,Math.ceil(rows.length/25));for(const r of rows.slice(page*25,page*25+25)){const b=n("button",r.phrase+" · "+fmt(r.hits.length));b.style.cssText="display:block;width:100%;text-align:left;margin:6px 0;overflow-wrap:anywhere";b.onclick=()=>{chosen=r;detailPage=0;detail()};e("il-list").append(b)}e("il-prev").disabled=page===0;e("il-next").disabled=(page+1)*25>=rows.length}function filter(){const q=e("il-search").value.trim().toLowerCase(),src=e("il-query").value;rows=I.phrases.filter(r=>r.phrase.includes(q)).map(r=>({phrase:r.phrase,hits:r.hits.filter(h=>!src||h.query===src)})).filter(r=>r.hits.length).sort((a,b)=>b.hits.length-a.hits.length||a.phrase.localeCompare(b.phrase));page=0;chosen=null;draw();detail()}e("il-query").onchange=filter;e("il-search").oninput=filter;e("il-prev").onclick=()=>{if(page){page--;draw()}};e("il-next").onclick=()=>{if((page+1)*25<rows.length){page++;draw()}};for(const h of I.held_labels)e("il-held").append(labelBox(D.products[h.product],h));e("il-method").textContent=JSON.stringify({coverage:I.query_coverage,limits:I.limits,source_batch_sha256:I.source_batch_sha256},null,2);e("il-export").onclick=()=>{if(!chosen)return;const obj={phrase:chosen.phrase,query:e("il-query").value||null,matches:chosen.hits.map(h=>({hit:h,product:D.products[h.product]})),limits:I.limits,source_batch_sha256:I.source_batch_sha256},u=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:"application/json"})),a=n("a","");a.href=u;a.download="evercraft-ingredient-phrase.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000)};filter()})();</script>"""

def render(doc):
    h=render_grocery(doc).decode()
    tag='<section id="chemistry">'
    require(h.count(tag)==1 and h.count("</html>")==1,"template changed")
    return h.replace(tag,SECTION+tag).replace("</nav>",'<a href="#phrase-lab">Ingredient evidence</a></nav>').replace("</html>",JS+"</html>").encode()

def self_test():
    a={"fdcId":1,"ingredients":"SALT, salt., FLOUR (WHEAT, BARLEY), 69,6% OATS","receipt_sha256":"a"}
    b={"fdcId":2,"ingredients":"SALT, broken (","receipt_sha256":"a"}
    q=analyze({"products":[a,b],"product_sources":[{"receipt_sha256":"a","query":"fixture"}]})
    require(q["parsed_labels"]==1 and len(q["held_labels"])==1 and q["distinct_phrases"]==3 and q["phrase_product_links"]==3,"parser fixture")
    salt=next(x for x in q["phrases"] if x["phrase"]=="salt")
    require(salt["observations"]==1 and salt["hits"][0]["variants"]==["SALT","salt."],"duplicate phrase fixture")
    require(b'id="phrase-lab"' in render({"grocery_phrase_index":{}}),"integration missing")
    print("FOOD_GROCERY_PHRASE_SELF_TEST PASS")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--root",type=Path,default=ROOT)
    p.add_argument("--self-test",action="store_true")
    a=p.parse_args()
    if a.self_test:self_test();return
    doc=load(a.root);q=analyze(doc)
    require((q["product_observations"],q["parsed_labels"],len(q["held_labels"]),q["distinct_phrases"],q["phrase_product_links"])==(1050,986,64,2717,9898),"pinned index coverage mismatch")
    doc["grocery_phrase_index"]=q
    receipt=encoded(q);rh=sha(receipt);write_once(a.root/"grocery-phrases"/"receipts"/(rh+".json"),receipt)
    doc["grocery_phrase_receipt_sha256"]=rh
    page=render(doc);h=sha(page);b=encoded(doc)
    require(len(page)<=96*1024*1024 and len(b)<=192*1024*1024,"output bound")
    out=a.root/"consumer"/h/"index.html";write_once(out,page);write_once(out.parent/"evidence.json",b)
    print(json.dumps({"status":"local_grocery_phrase_index_built","path":str(out),"html_sha256":h,"evidence_sha256":sha(b),"receipt_sha256":rh,"products_replayed":q["product_observations"],"parsed_labels":q["parsed_labels"],"held_labels":len(q["held_labels"]),"distinct_phrases":q["distinct_phrases"],"phrase_product_links":q["phrase_product_links"],"publication":"held","runtime_dispatched":False},indent=2))

if __name__=="__main__":main()
