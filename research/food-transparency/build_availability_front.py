#!/usr/bin/env python3
"""Bounded historical US food availability source acquisition; no intake inference."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import urllib.request
from collect_fda import sha, encoded, write_once
from collect_regional_census import ROOT
from build_import_source_front import parse, allowed, Redirect, require, checked
from build_trade_analysis import render as render_trade

HOME="1aa382d7bf4e79d2b6adb24e4610fbb359c226e0dc239f52d10e2b2c602d26d7"
EVIDENCE="e5cd32bb640086ebeac4e1cbb70837e944dca583420009f126dc8db4f81cb07b"
DOC="https://www.ers.usda.gov/data-products/food-availability-per-capita-data-system"
METHOD=DOC+"/food-availability-documentation"
LOSS=DOC+"/loss-adjusted-food-availability-documentation"
BASE="https://www.ers.usda.gov/media/"
SOURCES=[
 ("meat","Red meat, poultry and fish","availability","2022-11-16",BASE+"5363/red-meat-poultry-and-fish.csv?v=37119"),
 ("sweeteners","Added sugar and sweeteners","availability","2024-09-27",BASE+"5365/sugar-and-sweeteners-added.csv?v=56574"),
 ("produce","Fruit and vegetables","availability","2024-05-10",BASE+"5351/fruit-and-vegetables.csv?v=83969"),
 ("grains","Grains","availability","2024-06-05",BASE+"5353/grains.csv?v=80295"),
 ("calories","Calories","loss_adjusted_availability","2019-08-26",BASE+"5381/calories.csv?v=16627")]
MAX=8*1024*1024

def capture(root,s):
    ident,title,kind,updated,url=s
    require(allowed(url),"unapproved source")
    req=urllib.request.Request(url,headers={"User-Agent":"EvercraftFoodTransparency/0.25","Accept":"text/csv,application/octet-stream"})
    with urllib.request.build_opener(Redirect()).open(req,timeout=90) as res:
        final=res.geturl()
        require(allowed(final),"unapproved final source")
        raw=res.read(MAX+1)
    require(0<len(raw)<=MAX,"source byte bound")
    h=sha(raw);write_once(root/"raw"/(h+".csv"),raw)
    table=parse(raw)
    return {"id":ident,"title":title,"series_type":kind,"listed_update":updated,"source":{"requested_url":url,"final_url":final,"sha256":h,"bytes":len(raw),"retrieved_at_utc":datetime.now(timezone.utc).isoformat()},
      "status":"captured_pending_semantic_qualification","table":table}

def acquire(root):
    import sys
    sources=[]
    for s in SOURCES:
        try:
            v=capture(root,s)
        except (OSError,ValueError) as e:
            v={"id":s[0],"title":s[1],"series_type":s[2],"listed_update":s[3],"requested_url":s[4],"status":"held","blocker":type(e).__name__+": "+str(e)[:240]}
        sources.append(v)
        print("FOOD_AVAILABILITY "+s[0]+" "+v["status"],file=sys.stderr,flush=True)
    return {"schema":"evercraft.food-transparency.availability-source.v1","documentation":DOC,"methods":[METHOD,LOSS],"sources":sources,
      "limits":["Supply available for human use is a commodity balance-sheet estimate, not measured individual consumption.","Loss-adjusted estimates use modeled loss factors, not dietary recalls.","The published summary calorie series cannot be calculated beyond 2010 due to data limitations.","Listed file update dates are not necessarily the last observation year.","Raw cells preserved; table definitions, units and time coverage await semantic qualification.","No combination across commodities or inference of individual intake."]}

SECTION=r"""<section id="availability"><h2>How America's food supply has changed</h2><p>USDA ERS historical food availability and loss-adjusted availability are separate evidence from actual dietary recalls. Explore original source records. No consumption estimate is inferred.</p><p class="warn">Published summary calorie data stop in 2010. Other series have different coverage and measurement bases. Source cells are not yet qualified for cross-series comparisons.</p><div class="grid" id="av-stats"></div><label>Source table <select id="av-source" style="max-width:100%"></select></label><p id="av-status"></p><input id="av-query" placeholder="Search source cells: commodity, year or measure" aria-label="Search availability source"><p id="av-count"></p><p><button id="av-prev">Previous</button> <button id="av-next">Next</button> <button id="av-export">Export matching source records</button></p><div class="scroll"><table><thead><tr><th>Source CSV record</th><th>Original cells</th></tr></thead><tbody id="av-rows"></tbody></table></div><details><summary>Source provenance and limits</summary><pre id="av-method"></pre></details><p><a href="https://www.ers.usda.gov/data-products/food-availability-per-capita-data-system">Official ERS downloads</a> · <a href="https://www.ers.usda.gov/data-products/food-availability-per-capita-data-system/food-availability-documentation">Availability methodology</a> · <a href="https://www.ars.usda.gov/northeast-area/beltsville-md-bhnrc/beltsville-human-nutrition-research-center/food-surveys-research-group/docs/wweianhanes-2021-2023/">Actual dietary survey (separate acquisition pending)</a></p></section>"""
JS=r"""<script>(()=>{"use strict";const A=JSON.parse(document.getElementById("data").textContent).availability,el=x=>document.getElementById(x),n=(t,v)=>{const x=document.createElement(t);x.textContent=v;return x},fmt=x=>x.toLocaleString("en-US");for(const s of A.sources){const o=n("option",s.title+" · "+s.series_type.replaceAll("_"," "));o.value=s.id;el("av-source").append(o);const c=n("div","");c.className="card";const v=n("div",s.table?fmt(s.table.record_count):"Held");v.className="big";c.append(v,n("strong",s.title),n("p",s.table?"CSV records including headings/notes":s.blocker),n("small","Listed update: "+s.listed_update));el("av-stats").append(c)}let page=0,rows=[],current=null;function filter(){current=A.sources.find(s=>s.id===el("av-source").value);const q=el("av-query").value.trim().toLowerCase();rows=(current.table?.records||[]).filter(r=>r[1].some(c=>c.toLowerCase().includes(q)));page=0;el("av-status").textContent=current.status.replaceAll("_"," ")+" · "+current.series_type.replaceAll("_"," ");const {table,...meta}=current;el("av-method").textContent=JSON.stringify({source:meta,structure:table?{encoding:table.encoding,width_counts:table.width_counts,record_count:table.record_count}:null,limits:A.limits},null,2);draw()}function draw(){const out=el("av-rows");out.replaceChildren();const r=rows.slice(page*30,page*30+30);for(const [i,c] of r){const tr=n("tr",""),td=n("td",""),p=n("pre",JSON.stringify(c));p.style.margin="0";td.append(p);tr.append(n("td",String(i)),td);out.append(tr)}el("av-count").textContent=fmt(rows.length)+" matching CSV records · "+(rows.length?page*30+1:0)+"–"+(page*30+r.length)+" shown";el("av-prev").disabled=page===0;el("av-next").disabled=(page+1)*30>=rows.length;el("av-export").disabled=!current.table}el("av-source").onchange=filter;el("av-query").oninput=filter;el("av-prev").onclick=()=>{if(page)page--;draw()};el("av-next").onclick=()=>{if((page+1)*30<rows.length)page++;draw()};el("av-export").onclick=()=>{const {table,...meta}=current,u=URL.createObjectURL(new Blob([JSON.stringify({source:meta,records:rows,limits:A.limits},null,2)],{type:"application/json"})),a=n("a","");a.href=u;a.download="evercraft-availability-"+current.id+".json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000)};filter()})();</script>"""

def render(doc):
    html=render_trade(doc).decode()
    require(html.count('<section id="origin">')==1 and html.count("</html>")==1,"template mismatch")
    return html.replace('<section id="origin">',SECTION+'<section id="origin">').replace("</nav>",'<a href="#availability">Historical supply</a></nav>').replace("</html>",JS+"</html>").encode()

def self_test():
    p=parse(b"Year,Food,Value\n1999,Rice,0\n2020,Rice,NA\n")
    require(p["record_count"]==3 and p["records"][2][1][2]=="NA","missing token altered")
    require(len(SOURCES)==5 and len({s[0] for s in SOURCES})==5 and all(allowed(s[4]) for s in SOURCES),"source registry mismatch")
    require(b'id="availability"' in render({"availability":{}}),"missing section")
    print("FOOD_AVAILABILITY_SOURCE_SELF_TEST PASS")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--root",type=Path,default=ROOT);p.add_argument("--self-test",action="store_true");a=p.parse_args()
    if a.self_test:self_test();return
    old=a.root/"consumer"/HOME
    html=checked(old/"index.html",HOME);doc=json.loads(checked(old/"evidence.json",EVIDENCE))
    tag=b'<script id="data" type="application/json">'
    require(html.count(tag)==1 and encoded(json.loads(html.split(tag,1)[1].split(b"</script>",1)[0]))==encoded(doc),"prior consumer payload mismatch")
    root=a.root/"availability";av=acquire(root);b=encoded(av);rh=sha(b);write_once(root/"receipts"/(rh+".json"),b)
    require(any(s["status"]!="held" for s in av["sources"]),"all sources held; receipt "+rh)
    doc["availability"]=av;doc["availability_receipt_sha256"]=rh
    page=render(doc);h=sha(page);e=encoded(doc)
    require(len(page)<=96*1024*1024 and len(e)<=192*1024*1024,"output size bound")
    out=a.root/"consumer"/h/"index.html";write_once(out,page);write_once(out.parent/"evidence.json",e)
    print(json.dumps({"status":"local_consumer_availability_sources_built","path":str(out),"html_sha256":h,"evidence_sha256":sha(e),"availability_receipt_sha256":rh,"sources":[{"id":s["id"],"status":s["status"],"raw_sha256":s.get("source",{}).get("sha256"),"csv_records":s.get("table",{}).get("record_count"),"first_records":s.get("table",{}).get("first_records",[])[:3],"blocker":s.get("blocker")} for s in av["sources"]],"publication":"held","runtime_dispatched":False},indent=2))
if __name__=="__main__":main()
