#!/usr/bin/env python3
"""Private offline agricultural evidence lab, built only from pinned local evidence."""
import argparse
import json
import os
import tempfile
from pathlib import Path
from collect_fda import sha, encoded, write_once
from reconcile_systemia_evidence import ROOT, checked, ensure, reconcile, REGIONAL, VIEWS
from collect_state_apple_context import extract as state_extract, URL as STATE_URL, PARENT
from qualify_nass_sources import qualify, visible, SOURCES

REVIEW="464d9982e7cb67bf3250445ba906779378953d6df6f07067f6a924ddbecffc2b"
STATE="5e2ea70477a217b7ab91d88078ec85cce3446674d7a268bd814cbc3667d09e29"

def read_doc(directory,digest):
    return json.loads(checked(directory,digest,".json"))

def num(s):
    return int(s.split()[0].replace(",",""))

def measurements(county,state):
    rows={r["commodity"]:r for r in state["reported_rows"]}
    a,u,f,p=(rows[k] for k in ("APPLES","APPLES, UTILIZED","APPLES, FRESH MARKET","APPLES, PROCESSING"))
    total,used,fresh,processing=map(lambda r:num(r["production"]),(a,u,f,p))
    acres=num(a["harvested_acres"])
    value, fresh_value, process_value=map(lambda r:num(r["value_of_production_dollars"]),(u,f,p))
    ensure(0<used<=total and used==fresh+processing and value==fresh_value+process_value and acres>0 and value>0,"allocation mismatch")
    c=county["reported_values"]
    metrics=[]
    def add(key,label,scope,year,unit,val,kind,source,formula=None):
        metrics.append(dict(key=key,label=label,scope=scope,year=year,unit=unit,value=val,kind=kind,source=source,formula=formula))
    for year in ("2017","2022"):
        for field,label,unit in (("farms","Farms growing apples","farms"),("acres","Total apple acreage","acres"),("bearing_age_acres","Bearing-age acreage","acres"),("nonbearing_age_acres","Nonbearing-age acreage","acres")):
            add(field,label,"Yakima County",year,unit,c[year][field],"reported","county")
    for key,label,unit,val in (("harvested","Harvested acreage","acres",acres),("yield","Reported yield","lb/acre",num(a["yield"])),("production","Total production","lb",total),("utilized","Utilized production","lb",used),("fresh","Fresh market volume","lb",fresh),("processing","Processing volume","lb",processing),("value","Utilized production value","USD",value),("fresh_value","Fresh market value","USD",fresh_value),("processing_value","Processing value","USD",process_value)):
        add(key,label,"Washington state","2025",unit,val,"reported","state")
    for key,label,unit,val,formula in (
        ("utilization","Utilization","%",100*used/total,"utilized / total production × 100"),
        ("fresh_share","Fresh share of utilized volume","%",100*fresh/used,"fresh / utilized × 100"),
        ("processing_share","Processing share of utilized volume","%",100*processing/used,"processing / utilized × 100"),
        ("fresh_value_share","Fresh share of utilized value","%",100*fresh_value/value,"fresh value / utilized value × 100"),
        ("value_per_acre","Gross utilized value per harvested acre","USD/acre",value/acres,"utilized value / harvested acres; not profit")):
        add(key,label,"Washington state","2025",unit,round(val,2),"derived","state",formula)
    for key,label,unit in (("county_output","Production volume","lb"),("county_yield","Yield","lb/acre")):
        add(key,label,"Yakima County","not qualified",unit,None,"unknown","coverage")
    return metrics

def load(root):
    prior=read_doc(root/"systemia-review",REVIEW)
    ensure(prior==reconcile(root),"original reconciliation replay mismatch")
    county=read_doc(root/"regional"/"handoffs",REGIONAL)["regional_evidence"]
    state=read_doc(root/"regional"/"state-context"/"receipts",STATE)
    ensure(state["requested_url"]==STATE_URL and state["qualification_sha256"]==PARENT and state["county_production_lb"] is None and state["county_yield_lb_per_acre"] is None,"state scope mismatch")
    fresh=state_extract(checked(root/"regional"/"state-context"/"raw",state["raw_sha256"],".html"))
    ensure(all(state[k]==v for k,v in fresh.items()),"state replay mismatch")
    cover=read_doc(root/"regional"/"source-qualification"/"receipts",PARENT)
    texts={}
    for s in cover["sources"]:
        k=s["source_id"]
        ensure(k in SOURCES and s["requested_url"]==SOURCES[k] and k not in texts,"coverage source mismatch")
        texts[k]=visible(checked(root/"regional"/"source-qualification"/"raw",s["sha256"],".html"))
    ensure(set(texts)==set(SOURCES),"coverage sources incomplete")
    ensure(all(cover[k]==v for k,v in qualify(texts).items()),"coverage replay mismatch")
    return {"schema":"evercraft.food-transparency.visual-lab.v1","mission":"FOOD-TRANSPARENCY-001",
      "metrics":measurements(county,state),"verification":prior["verification"],
      "views":[{"label":label,"href":"../../"+rel+"/"+VIEWS[rel]+"/index.html"} for label,rel in (("FDA Recall Observatory","archive/explorer"),("USDA Food Passport","products/explorer"),("Ingredient Intelligence","products/ingredients"))],
      "sources":{"county":{"name":"USDA NASS Census of Agriculture, Table 31","scope":"Yakima County, 2017 and 2022","url":county["source_url"],"receipt_sha256":REGIONAL,"raw_sha256":county["pdf_sha256"],"retrieved_at_utc":county["retrieved_at_utc"],"limitations":county["limitations"]},
      "state":{"name":"USDA NASS State Agriculture Overview","scope":state["scope"],"url":STATE_URL,"receipt_sha256":STATE,"raw_sha256":state["raw_sha256"],"retrieved_at_utc":state["retrieved_at_utc"],"limitations":state["limitations"]},
      "coverage":{"name":"USDA NASS reporting coverage","scope":"County source qualification, not a series availability census","receipt_sha256":PARENT,"findings":cover["findings"],"sources":cover["sources"],"limitations":["Quick Stats query did not run: no existing API credential in owner process.","County production and yield remain unknown."]}},
      "gaps":["County production and yield: unresolved.","Geospatial crop and irrigation mapping: not acquired.","Packing, cold storage and distribution capacity: not acquired.","Farm-to-product traceability: not established.","AgNormal: prospective partner only; outreach held.","Systemia routing evaluated; live execution gate, lease and heartbeat not demonstrated."],
      "publication":"held","runtime_dispatched":False}

HTML=r"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'">
<title>Evercraft | Food & Agriculture Lab</title>
<style>
:root{color-scheme:dark;--bg:#0b1119;--panel:#151f2b;--line:#30404c;--ink:#e7edf0;--muted:#9dacba;--accent:#a7e3b3;--gold:#e7c284}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}main{max-width:1220px;margin:auto;padding:26px}header{border-bottom:1px solid var(--line);padding:20px 0 28px}h1{font-size:clamp(30px,5vw,54px);line-height:1.08;margin:12px 0}h2{font-size:23px;margin:0 0 12px}h3{margin:0 0 8px}p{margin:8px 0 12px;color:var(--muted)}.tag{color:var(--accent);font-size:12px;letter-spacing:.15em;text-transform:uppercase}.note{color:var(--gold)}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:12px;margin:22px 0}.card,section{border:1px solid var(--line);background:var(--panel);border-radius:15px;padding:20px}section{margin:18px 0}.big{font-size:29px;color:var(--accent);font-weight:700}.controls{display:flex;flex-wrap:wrap;gap:12px;align-items:end}label{display:grid;gap:6px;font-size:14px;color:var(--muted)}select,button,a.action{font:inherit;background:#202e3a;color:var(--ink);padding:9px 13px;border:1px solid #526573;border-radius:8px}button,a.action{cursor:pointer}a{color:var(--accent);overflow-wrap:anywhere}button:focus-visible,a:focus-visible,select:focus-visible{outline:2px solid var(--accent)}.barrow{margin:18px 0}.barlabel{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}.track{height:15px;background:#2d3c48;border-radius:5px;margin:8px 0}.fill{height:100%;background:var(--accent);border-radius:5px}.unknown{color:var(--gold)}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:10px;border-bottom:1px solid var(--line);vertical-align:top}th{color:var(--muted);font-size:13px}.scroll{overflow:auto}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.5 monospace;color:var(--muted)}details{margin:12px 0}summary{cursor:pointer;color:var(--accent)}.links{display:flex;flex-wrap:wrap;gap:10px}footer{color:var(--muted);font-size:13px;padding:15px 0}li{margin:7px 0}@media(max-width:550px){main{padding:14px}section,.card{padding:14px}}
</style></head><body><main>
<header><div class="tag">Evercraft Research · FAIE · private evidence lab</div><h1>American Food Transparency</h1><p>Explore food and agricultural evidence. Separate geography, dates, reported measurements and derived indicators.</p><p class="note">Pinned historical snapshots. Not a current recall clearance, farm origin claim, or investment decision.</p></header>
<div class="grid" id="cards"></div>
<section><h2>Agricultural comparison</h2><p>Choose a geography and measure. Bars compare only the same measure and unit; unknown values are never zero.</p>
<div class="controls"><label>Geography<select id="scope"><option>Yakima County</option><option>Washington state</option></select></label><label>Measurement<select id="metric"></select></label><button id="export">Export selected comparison JSON</button></div>
<div id="chart" aria-live="polite"></div><p id="formula"></p><div id="market"></div>
</section>
<section><h2>Food evidence</h2><p>Open the existing hash-checked offline explorers.</p><div class="links" id="links"></div></section>
<section><h2>Evidence register</h2><div class="scroll"><table><thead><tr><th>Geography / year</th><th>Measure</th><th>Value</th><th>Evidence</th></tr></thead><tbody id="rows"></tbody></table></div><div id="sources"></div><button id="all">Export full research snapshot JSON</button></section>
<section><h2>Research gaps</h2><ul id="gaps"></ul></section>
<footer>Local preview · no external runtime · publication held · no automatic farm or product matching</footer>
</main><script id="payload" type="application/json">__DATA__</script>
<script>
"use strict";
const D=JSON.parse(document.getElementById("payload").textContent);
const el=id=>document.getElementById(id);
function make(tag,txt,cls){const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;if(cls)n.className=cls;return n}
const fmt=v=>v===null?"Unknown":new Intl.NumberFormat("en-US",{maximumFractionDigits:2}).format(v);
const show=r=>r.value===null?"Unknown":fmt(r.value)+" "+r.unit;
const card=(v,label,desc)=>{const c=make("div",undefined,"card");c.append(make("div",fmt(v),"big"),make("h3",label),make("p",desc));el("cards").append(c)};
card(D.verification.archive_original_rows_replayed,"FDA archive rows","National enforcement snapshot, 2026-11-27; not unique recall events.");
card(D.verification.distinct_fdc_ids,"USDA product IDs","Bounded branded food sample, 2026-11-30.");
card(D.verification.ingredient_phrases,"Ingredient phrases","Label parsing heuristic, not chemical identities.");
card(D.metrics.find(r=>r.key==="value").value,"USD utilized apple value","Washington state, 2025; gross value, not profit.");
for(const v of D.views){const a=make("a",v.label,"action");a.href=v.href;el("links").append(a)}
for(const r of D.metrics){const t=make("tr");for(const v of [r.scope+" / "+r.year,r.label,show(r),r.kind+" · "+r.source])t.append(make("td",v));el("rows").append(t)}
for(const [key,s] of Object.entries(D.sources)){const box=make("details");box.append(make("summary",s.name+" · "+s.scope));if(s.url){const a=make("a","Official source (opens online)");a.href=s.url;a.target="_blank";a.rel="noopener noreferrer";box.append(a)}box.append(make("pre",JSON.stringify(s,null,2)));el("sources").append(box)}
for(const s of D.gaps)el("gaps").append(make("li",s));
function selection(){return D.metrics.filter(r=>r.scope===el("scope").value&&r.key===el("metric").value)}
function populate(){const select=el("metric");select.replaceChildren();const seen=new Set();for(const r of D.metrics.filter(r=>r.scope===el("scope").value)){if(seen.has(r.key))continue;seen.add(r.key);const o=make("option",r.label);o.value=r.key;select.append(o)}draw()}
function draw(){const rows=selection(),chart=el("chart");chart.replaceChildren();const max=Math.max(1,...rows.filter(r=>r.value!==null).map(r=>r.value));for(const r of rows){const b=make("div",undefined,"barrow"),label=make("div",undefined,"barlabel");label.append(make("span",r.year+" · "+r.kind),make("strong",show(r),r.value===null?"unknown":""));b.append(label);if(r.value!==null){const track=make("div",undefined,"track"),fill=make("div",undefined,"fill");fill.style.width=Math.max(0,100*r.value/max)+"%";track.append(fill);b.append(track)}chart.append(b)}el("formula").textContent=rows[0]?.formula||"Source-reported measurement or explicit unknown; no cross-geography estimate.";
const market=el("market");market.replaceChildren();if(el("scope").value==="Washington state"){market.append(make("h3","Utilized production allocation · 2025"));const vals=D.metrics.filter(r=>["fresh_share","processing_share"].includes(r.key));for(const r of vals){const label=make("div",r.label+": "+show(r));const track=make("div",undefined,"track"),fill=make("div",undefined,"fill");fill.style.width=r.value+"%";track.append(fill);market.append(label,track)}}}
function save(name,data){const blob=new Blob([JSON.stringify(data,null,2)+"\n"],{type:"application/json"}),url=URL.createObjectURL(blob),a=make("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}
el("scope").addEventListener("change",populate);el("metric").addEventListener("change",draw);el("export").addEventListener("click",()=>{const rows=selection();save("evercraft-comparison.json",{schema:D.schema,mission:D.mission,rows,sources:Object.fromEntries([...new Set(rows.map(r=>r.source))].map(k=>[k,D.sources[k]])),publication:D.publication})});el("all").addEventListener("click",()=>save("evercraft-food-lab.json",D));populate();
</script></body></html>"""

def render(doc):
    return HTML.replace("__DATA__",json.dumps(doc,ensure_ascii=False).replace("<","\\u003c").replace(">","\\u003e").replace("&","\\u0026")).encode()

def self_test():
    county={"reported_values":{y:{"farms":10,"acres":100,"bearing_age_acres":90,"nonbearing_age_acres":10} for y in ("2017","2022")}}
    def r(n,p,v="",a="",y=""):
        return {"commodity":n,"production":p,"value_of_production_dollars":v,"harvested_acres":a,"yield":y}
    state={"reported_rows":[r("APPLES","100 LB",a="10",y="10 LB / ACRE"),r("APPLES, UTILIZED","80 LB","100"),r("APPLES, FRESH MARKET","60 LB","90"),r("APPLES, PROCESSING","20 LB","10")]}
    m=measurements(county,state)
    ensure(next(x for x in m if x["key"]=="fresh_share")["value"]==75,"share formula")
    ensure(next(x for x in m if x["key"]=="value_per_acre")["value"]==10,"value per acre formula")
    ensure(all(x["value"] is None for x in m if x["kind"]=="unknown"),"unknown value imputed")
    ensure(b"\\u003c/script\\u003e" in render({"x":"</script>"}),"script escaping")
    state["reported_rows"][3]["production"]="21 LB"
    try:
        measurements(county,state)
    except ValueError:
        pass
    else:
        raise AssertionError("inconsistent allocation accepted")
    print("FOOD_VISUAL_LAB_SELF_TEST PASS")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test",action="store_true")
    p.add_argument("--root",type=Path,default=ROOT)
    a=p.parse_args()
    if a.self_test:
        self_test()
        return
    doc=load(a.root)
    payload=encoded(doc)
    h=sha(payload)
    page=render(doc)
    ph=sha(page)
    out=a.root/"lab"/ph/"index.html"
    write_once(out,page)
    write_once(a.root/"lab"/ph/"evidence.json",payload)
    print(json.dumps({"status":"local_visual_lab_built","html_sha256":ph,"evidence_sha256":h,"path":str(out),"metrics":len(doc["metrics"]),"linked_explorers":len(doc["views"]),"publication":"held","runtime_dispatched":False},indent=2))

if __name__=="__main__":
    main()
