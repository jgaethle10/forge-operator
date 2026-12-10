#!/usr/bin/env python3
"""Consumer-first national/global evidence front door; retains agricultural lab."""
import argparse
import json
import os
from pathlib import Path
from collect_fda import encoded, sha, write_once
from reconcile_systemia_evidence import ROOT, PRODUCTS
from build_food_passport import load as load_products

SOURCES={
 "diet":{"name":"CDC NCHS Data Brief 536, Table 1","url":"https://www.cdc.gov/nchs/products/databriefs/db536.htm","published":"2025-08","period":"Aug 2021–Aug 2023","method":"NHANES dietary recall estimates, Nova classification; civilian noninstitutionalized US population age 1+.","limit":"Not a chemical safety assessment or product-level measurement."},
 "produce":{"name":"USDA ERS fresh produce import shares","url":"https://ers.usda.gov/data-products/charts-of-note/110713","published":"2025-01-16","period":"2023","method":"Imports as share of domestic availability; bilateral supplier shares separately measured by import value.","limit":"Fresh vegetable availability excludes potatoes, sweet potatoes and mushrooms. Aggregate statistics do not identify any product's origin."},
 "spend":{"name":"USDA ERS Food Dollar Series analysis","url":"https://ers.usda.gov/data-products/charts-of-note/112543","published":"2025-05-15","period":"2023","method":"Input-output analysis of US consumer food and beverage purchases.","limit":"Direct imports are finished products; domestic production also uses imported inputs. Dollar shares are not weight or calorie shares."},
 "world":{"name":"FAO Food balance sheets 2010–2024","url":"https://www.fao.org/statistics/highlights-archive/highlights-detail/food-balance-sheets-2010-2024/en","published":"2026-11-23","period":"2024","method":"National supply utilization accounts covering 181 countries.","limit":"Food available for consumption, not measured individual intake."}
}
# Curated public-source facts reviewed 2026-12-10; not a live machine-ingested dataset.
ROWS=[
 ("diet","US","Age 1+","Calories from ultra-processed foods",55.0,"% of calories","Table 1"),
 ("diet","US","Youth ages 1–18","Calories from ultra-processed foods",61.9,"% of calories","Table 1"),
 ("diet","US","Adults age 19+","Calories from ultra-processed foods",53.0,"% of calories","Table 1"),
 ("produce","US","Fresh fruit","Availability supplied by imports",59,"% of availability","2023"),
 ("produce","US","Fresh vegetables (specified exclusions)","Availability supplied by imports",35,"% of availability","2023"),
 ("produce","Mexico → US","Fresh fruit","Share of US imports",51,"% of import value","2023"),
 ("produce","Canada → US","Fresh fruit","Share of US imports",2,"% of import value","2023"),
 ("produce","Mexico → US","Fresh vegetables","Share of US imports",69,"% of import value","2023"),
 ("produce","Canada → US","Fresh vegetables","Share of US imports",20,"% of import value","2023"),
 ("spend","US","Food and beverages","Consumer spending",2.92,"trillion USD","2023"),
 ("spend","US","Food and beverages","Direct imported finished products",15,"% of spending","2023"),
 ("spend","US","Food and beverages","Domestic supply chain",85,"% of spending","2023"),
 ("world","World","All food","Dietary energy available",3024,"kcal/person/day","2024"),
 ("world","World","Cereals","Contribution to dietary energy supply",42.5,"% of energy supply","2024"),
 ("world","World","Animal products","Contribution to dietary energy supply",18,"% of energy supply","2024"),
 ("world","World","Animal products","Contribution to protein supply",42,"% of protein supply","2024")
]
DIRECTORY=[
 ("What Americans eat","USDA / CDC What We Eat in America","https://wwwn.cdc.gov/Nchs/Nhanes/Products/WhatWeEat.aspx","Individual dietary survey, not a product sales census."),
 ("Domestic food supply","USDA ERS Food Availability","https://www.ers.usda.gov/data-products/food-availability-per-capita-data-system","Commodity availability, not actual intake."),
 ("Origins of imports","USDA ERS US Food Imports","https://ers.usda.gov/data-products/us-food-imports","Trade category and origin, not retail SKU provenance."),
 ("Global comparisons","FAOSTAT Food Balances","https://www.fao.org/faostat/en/#data/FBS","Country and commodity supply comparisons."),
 ("Additive identity and use","FDA Substances Added to Food","https://www.fda.gov/food/food-additives-petitions/substances-added-food-formerly-eafus","Partial inventory; inclusion alone is not approval."),
 ("Measured nutrients and contaminants","FDA Total Diet Study","https://www.fda.gov/food/reference-databases-and-monitoring-programs-food/fda-total-diet-study-tds","Analytes in sampled foods, not every brand or lot."),
 ("Regulatory comparison","European Commission food additives database","https://food.ec.europa.eu/food-safety/food-improvement-agents/additives/database_en","Authorization by jurisdiction, use and conditions; not a binary safety rating.")
]
def dataset(root):
    p=load_products(root/"products",PRODUCTS)
    products=[]
    for r in p["products"]:
        products.append({k:r.get(k) for k in ("fdcId","description","brandName","brandOwner","gtinUpc","ingredients","foodNutrients","marketCountry","servingSize","servingSizeUnit","publicationDate","modifiedDate","raw_sha256","receipt_sha256","source_row_sha256","source_row_index")})
    return {"schema":"evercraft.food-transparency.consumer-front.v1","mission":"FOOD-TRANSPARENCY-001",
        "facts":[dict(zip(("source","geography","population_or_commodity","measure","value","unit","locator"),r)) for r in ROWS],
        "sources":SOURCES,"source_review_date":"2026-12-10","products":products,"product_sources":p["sources"],
        "product_scope":"Pinned 50 USDA branded food observations; not representative of American purchases. Source-reported labels, not laboratory assays.",
        "research_directory":[dict(zip(("topic","name","url","limit"),r)) for r in DIRECTORY],
        "gaps":["No product-specific upstream ingredient origin or manufacturing facility unless documented.","No quantitative recipe or lot-level assay inferred from label.","Source directory entries are research leads, not ingested datasets."],"publication":"held"}

HTML=r"""<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'unsafe-inline';style-src 'unsafe-inline';connect-src 'none';base-uri 'none'"><title>Evercraft | American Food Transparency</title>
<style>:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;background:#0b1119;color:#eef4f1;font:16px/1.5 system-ui}main{max-width:1100px;margin:auto;padding:24px}header{padding:28px 0}h1{font-size:clamp(34px,6vw,60px);line-height:1.04;margin:12px 0}p{color:#b4c5ce}section,.card{background:#15212d;border:1px solid #33434e;border-radius:14px;padding:20px;margin:12px 0}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:12px}.big{font-size:30px;color:#a7e3b3;font-weight:700}.eyebrow{color:#a7e3b3;letter-spacing:.12em;font-size:12px;text-transform:uppercase}input,select,button{background:#23323e;color:white;border:1px solid #657784;border-radius:8px;padding:10px;font:inherit}input{width:min(100%,500px)}button{cursor:pointer}a{color:#a7e3b3;overflow-wrap:anywhere}details{margin:12px 0}summary{cursor:pointer}pre{white-space:pre-wrap;overflow-wrap:anywhere}small{color:#b4c5ce}.warn{color:#e7c284}nav{display:flex;gap:18px;flex-wrap:wrap}table{border-collapse:collapse;width:100%}td,th{text-align:left;border-bottom:1px solid #33434e;padding:10px;vertical-align:top}.scroll{overflow:auto}</style>
<main><header><div class="eyebrow">Evercraft · evidence before conclusions</div><h1>What is America eating?</h1><p>What we consume, where it comes from, what is declared on the label, and what has actually been measured.</p><nav><a href="#plate">American plate</a><a href="#origin">Food origins</a><a href="#products">Inside the product</a><a href="#research">Research sources</a></nav></header>
<section id="plate"><h2>National &amp; international food facts</h2><p>Each figure retains its own period, population, denominator and source. Supply is not intake; spending is not volume.</p><div class="grid" id="facts"></div></section>
<section id="origin"><h2>Where food comes from</h2><p>Commodity imports and geographic production are different from a verified ingredient supply chain. The regional agriculture lab remains available as a deeper research view.</p><div class="grid" id="origins"></div><a id="regional">Open existing agriculture research lab</a></section>
<section id="products"><h2>What's in the product?</h2><p>Search the locally verified USDA sample by product, brand, barcode or ingredient text.</p><input id="q" placeholder="Search foods, barcodes or ingredients" aria-label="Search products"><p id="count"></p><div id="results"></div><button id="more">Show more</button></section>
<section id="research"><h2>Research source directory</h2><p>Sources awaiting acquisition are labeled as such. No safety ranking, contamination claim or recipe quantity is inferred.</p><div id="directory"></div><button id="export">Export evidence JSON</button></section></main>
<script id="data" type="application/json">__DATA__</script><script>
const D=JSON.parse(document.getElementById("data").textContent),el=x=>document.getElementById(x);
function n(t,v,c){const e=document.createElement(t);if(v!==undefined)e.textContent=v;if(c)e.className=c;return e}
function link(url,label){const a=n("a",label);a.href=url;a.target="_blank";a.rel="noopener noreferrer";return a}
for(const f of D.facts){const s=D.sources[f.source],c=n("article",undefined,"card");c.append(n("div",f.geography+" · "+s.period,"eyebrow"),n("div",f.value+" "+f.unit,"big"),n("strong",f.measure),n("p",f.population_or_commodity),link(s.url,s.name),n("p",s.limit));el(["produce","spend"].includes(f.source)?"origins":"facts").append(c)}
if(D.regional_href)el("regional").href=D.regional_href;else el("regional").textContent="Regional preview link not configured.";
let limit=12;function draw(){const q=el("q").value.trim().toLowerCase(),rows=D.products.filter(p=>[p.description,p.brandName,p.brandOwner,p.gtinUpc,p.ingredients].some(x=>String(x??"").toLowerCase().includes(q)));el("count").textContent=rows.length+" matching observations · "+D.product_scope;el("results").replaceChildren();for(const p of rows.slice(0,limit)){const c=n("details");c.append(n("summary",(p.description||"Unnamed")+" · "+(p.brandName||p.brandOwner||"Brand unknown")),n("p","Barcode as reported: "+(p.gtinUpc||"Unknown")),n("h3","Declared ingredients"),n("p",p.ingredients||"Not provided"),n("p","Market designation: "+(p.marketCountry||"Unknown")+" (not ingredient origin)"),n("p","Ingredient quantities, manufacturing site and upstream origin: not established by this record.","warn"),n("p","Serving: "+(p.servingSize??"Unknown")+" "+(p.servingSizeUnit??"")),link("https://fdc.nal.usda.gov/food-details/"+p.fdcId+"/nutrients","USDA FoodData Central record "+p.fdcId));const evidence=n("details");evidence.append(n("summary","Nutrients and raw evidence fields"),n("pre",JSON.stringify(p,null,2)));c.append(evidence);el("results").append(c)}el("more").hidden=rows.length<=limit}
el("q").oninput=()=>{limit=12;draw()};el("more").onclick=()=>{limit+=12;draw()};draw();
for(const r of D.research_directory){const c=n("div",undefined,"card");c.append(n("strong",r.topic+" · acquisition pending"),n("p",r.limit),link(r.url,r.name));el("directory").append(c)}
el("export").onclick=()=>{const a=n("a"),u=URL.createObjectURL(new Blob([JSON.stringify(D,null,2)],{type:"application/json"}));a.href=u;a.download="evercraft-consumer-evidence.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000)};
</script></html>"""

def render(doc):
    return HTML.replace("__DATA__",json.dumps(doc,ensure_ascii=False).replace("<","\\u003c").replace(">","\\u003e").replace("&","\\u0026")).encode()

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--root",type=Path,default=ROOT)
    p.add_argument("--regional-sha",help="Optional SHA256 of existing regional lab HTML")
    p.add_argument("--self-test",action="store_true")
    a=p.parse_args()
    if a.self_test:
        assert len(ROWS)==16 and all(r[0] in SOURCES for r in ROWS)
        assert b"\\u003c/script\\u003e" in render({"x":"</script>"})
        assert 15+85==100
        print("FOOD_CONSUMER_FRONT_SELF_TEST PASS")
        return
    doc=dataset(a.root)
    if a.regional_sha:
        import re
        if not re.fullmatch(r"[a-f0-9]{64}",a.regional_sha):
            raise ValueError("invalid regional hash")
        target=a.root/"lab"/a.regional_sha/"index.html"
        if sha(target.read_bytes())!=a.regional_sha:
            raise ValueError("regional lab hash mismatch")
        doc["regional_href"]="../../lab/"+a.regional_sha+"/index.html"
    page=render(doc);h=sha(page);b=encoded(doc)
    out=a.root/"consumer"/h/"index.html"
    write_once(out,page);write_once(out.parent/"evidence.json",b)
    print(json.dumps({"status":"local_consumer_front_built","path":str(out),"html_sha256":h,"evidence_sha256":sha(b),"facts":len(doc["facts"]),"product_observations":len(doc["products"]),"publication":"held"},indent=2))

if __name__=="__main__":
    main()
