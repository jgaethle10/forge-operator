#!/usr/bin/env python3
"""Qualified USDA ERS import comparisons, with pinned raw replay and explicit denominators."""
import argparse
from collections import defaultdict
from decimal import Decimal
import json
import os
from pathlib import Path
import re
from collect_fda import sha, encoded, write_once
from collect_regional_census import ROOT
from build_import_source_front import parse, integrated, require, checked

HOME="ccc181c9de93526c8dc0dd3627d140ee4d60993a41b0c35c693c15c54ae99a4e"
EVIDENCE="2b63e0118989f0d655b4a57a3b0d8daa6cca9f3b24125450789ab1cb62caeece"
RAW="55e841b5e40778f91dd5a4022068cf84caf88c9072b1b204f0eea90e68d914ae"
RECEIPT="a5b9336422b89f727e519082dcde15af6fb7a150d67392139997d15bbfa50e63"
HEADER=["Commodity","Country","UOM","Category","SubCategory","RowNumber","YearNum","FoodValue"]
EXCLUDE={"Food dollars","Food volume","Prices"}
SPECIAL={"WORLD","WORLD (Quantity)","REST OF WORLD"}
METHOD="https://www.ers.usda.gov/data-products/us-food-imports/documentation"

def qualify(records):
    require(records[0]==[1,HEADER],"unexpected ERS header")
    groups=defaultdict(list); qty=defaultdict(list); identities=set(); annual=0; other=0
    for expected,(i,x) in enumerate(records[1:],2):
        require(i==expected and len(x)==8,"record locator mismatch")
        c,country,u,cat,sub,row,y,v=x
        require(all(x) and re.fullmatch(r"-?\d+(?:\.\d+)?",v) and row.isdigit(),"invalid source fields")
        key=(cat,c,sub,country,u,y)
        require(key not in identities,"duplicate source series/year")
        identities.add(key)
        if y in ("means","means10years"):other+=1;continue
        require(y.isdigit() and 1999<=int(y)<=2025,"unexpected year")
        annual+=1
        if cat in EXCLUDE:continue
        require(sub=="Foods" and Decimal(v)>=0,"unexpected detailed record")
        k=(cat,c,sub,y)
        if u=="Million $":
            require(country!="WORLD (Quantity)","quantity in value series")
            groups[k].append([i,country,v])
        elif country=="WORLD (Quantity)":
            qty[k].append([i,u,v])
        else:raise ValueError("unexpected detailed series")
    result=[]
    for k,rs in sorted(groups.items()):
        w=[r for r in rs if r[1]=="WORLD"]
        require(len(w)==1,"missing or duplicate world denominator")
        countries=[r for r in rs if r[1]!="WORLD"]
        total=Decimal(w[0][2]); subtotal=sum((Decimal(r[2]) for r in countries),Decimal(0))
        gap=total-subtotal
        # No adjustment or imputation: expose the source difference.
        result.append({"category":k[0],"commodity":k[1],"subcategory":k[2],"year":int(k[3]),
          "world":w[0],"suppliers":sorted(countries,key=lambda r:(-Decimal(r[2]),r[1])),
          "world_quantity":qty.get(k,[]),"difference_million_usd":str(gap),
          "share_available":total>0 and abs(gap)<=Decimal("0.5") and subtotal<=total+Decimal("0.5")})
    require(set(qty)<=set(groups),"quantity without matching value group")
    return {"annual_rows":annual,"nonannual_rows":other,"source_data_rows":annual+other,
      "commodity_series":len({(r["category"],r["commodity"],r["subcategory"]) for r in result}),
      "named_source_labels":len({x[1] for _,x in records[1:]}-SPECIAL),
      "groups":result,"nonzero_reconciliation_differences":sum(Decimal(r["difference_million_usd"])!=0 for r in result),
      "max_absolute_difference_million_usd":str(max(abs(Decimal(r["difference_million_usd"])) for r in result)),
      "methodology":METHOD,"source_raw_sha256":RAW,
      "limits":["Nominal customs value, not retail spend, consumption or physical quantity.",
      "Supplier labels describe reported trade origins; not upstream farm or ingredient origin.",
      "Named suppliers selected by latest-year value in ERS methodology; REST OF WORLD is an aggregate, not a country.",
      "Commodity totals and subgroups overlap; never sum across selected commodity series.",
      "Quantity is worldwide only here and retains source units; do not aggregate incompatible units.",
      "Shares use the source WORLD denominator; differences are shown, never redistributed. A 0.5 million USD absolute reconciliation guard is an engineering criterion for this pinned file, not an official tolerance. Zero denominators have no share.",
      "45 nonannual summary records and annual price/summary tables retained in raw explorer, excluded from detailed comparisons."]}

def verify_csv_replay(trade,replay):
    # JSON object keys are strings on disk, whereas parse() returns integer
    # width histogram keys. Compare canonical JSON without discarding any field.
    mismatches=[k for k,v in replay.items() if k not in trade or encoded(trade[k])!=encoded(v)]
    require(not mismatches,"CSV replay mismatch in fields: "+", ".join(mismatches))

def load(root):
    old=root/"consumer"/HOME
    html=checked(old/"index.html",HOME)
    doc=json.loads(checked(old/"evidence.json",EVIDENCE))
    start=b'<script id="data" type="application/json">'
    require(html.count(start)==1 and encoded(json.loads(html.split(start,1)[1].split(b"</script>",1)[0]))==encoded(doc),"consumer payload mismatch")
    trade=json.loads(checked(root/"trade-imports"/"receipts"/(RECEIPT+".json"),RECEIPT))
    require(trade==doc["trade_source"] and doc["trade_receipt_sha256"]==RECEIPT and trade["source"]["sha256"]==RAW,"trade receipt mismatch")
    replay=parse(checked(root/"trade-imports"/"raw"/(RAW+".csv"),RAW))
    verify_csv_replay(trade,replay)
    q=qualify(replay["records"])
    require(q["source_data_rows"]==20601 and q["annual_rows"]==20556 and q["nonannual_rows"]==45 and q["commodity_series"]==72 and q["named_source_labels"]==62 and len(q["groups"])==1944 and q["nonzero_reconciliation_differences"]==30 and Decimal(q["max_absolute_difference_million_usd"])==Decimal("0.5"),"pinned source coverage mismatch")
    doc["trade_analysis"]=q
    return doc

SECTION=r"""<section id="trade-analysis"><h2>Explore America's international food origins</h2><p>USDA ERS · 1999–2025 · annual nominal import values. Select one commodity series and year to compare reported source labels and the original WORLD total.</p><div class="grid" id="ta-stats"></div><label>Commodity series <select id="ta-series" style="max-width:100%"></select></label> <label>Year <select id="ta-year"></select></label><h3 id="ta-total"></h3><p id="ta-quantity"></p><p id="ta-gap" class="warn"></p><div id="ta-suppliers"></div><h3>World import value history · million USD, nominal</h3><svg id="ta-chart" viewBox="0 0 800 240" style="width:100%;height:auto;background:#101923;border-radius:8px" role="img" aria-label="World import value by year"></svg><p>Source-country labels do not establish where an individual product or ingredient was grown. The residual grouping is not a country. Imports are not domestic availability or intake.</p><button id="ta-export">Export selected series and year</button><details><summary>Methods and limitations</summary><p><a href="https://www.ers.usda.gov/data-products/us-food-imports/documentation">Official USDA methodology</a></p><pre id="ta-method"></pre></details></section>"""
JS=r"""<script>(()=>{"use strict";const A=JSON.parse(document.getElementById("data").textContent).trade_analysis,el=x=>document.getElementById(x),fmt=x=>Number(x).toLocaleString("en-US",{maximumFractionDigits:2}),n=(t,v)=>{const e=document.createElement(t);e.textContent=v;return e},key=r=>JSON.stringify([r.category,r.commodity,r.subcategory]);const series=new Map();for(const g of A.groups){const k=key(g);if(!series.has(k))series.set(k,[]);series.get(k).push(g)}for(const [k,v] of [...series].sort((a,b)=>a[1][0].commodity.localeCompare(b[1][0].commodity))){const o=n("option",v[0].commodity+" · "+v[0].category);o.value=k;el("ta-series").append(o);if(v[0].commodity==="Coffee beans, unroasted")el("ta-series").value=k}
for(const [v,k] of [[A.source_data_rows,"Source data rows"],[A.commodity_series,"Detailed commodity series"],[A.named_source_labels,"Named source labels"],[A.groups.length,"Commodity-year comparisons"]]){const c=n("div","");c.className="card";const b=n("div",fmt(v));b.className="big";c.append(b,n("p",k));el("ta-stats").append(c)}
function current(){return series.get(el("ta-series").value).find(r=>r.year===Number(el("ta-year").value))}
function years(){const y=el("ta-year");y.replaceChildren();for(const g of series.get(el("ta-series").value).slice().sort((a,b)=>b.year-a.year)){const o=n("option",String(g.year));o.value=g.year;y.append(o)}draw()}
function draw(){const g=current(),total=Number(g.world[2]);el("ta-total").textContent=g.commodity+" · "+g.year+" · $"+fmt(total)+" million worldwide";el("ta-quantity").textContent=g.world_quantity.length?"Reported world quantity: "+g.world_quantity.map(r=>fmt(r[2])+" "+r[1]+" (CSV record "+r[0]+")").join("; "):"World quantity not reported in this scope.";el("ta-gap").textContent="WORLD minus listed supplier values: "+g.difference_million_usd+" million USD. "+(g.share_available?"Shares calculated from WORLD.":"Shares withheld: denominator or reconciliation guard.");const out=el("ta-suppliers");out.replaceChildren();for(const [i,c,v] of g.suppliers){const line=n("p",c+": $"+fmt(v)+" million"+(g.share_available?" · "+fmt(100*Number(v)/total)+"%":"")+" · record "+i);out.append(line);if(g.share_available){const track=n("div",""),bar=n("div","");track.style.cssText="height:9px;background:#2e3c48;border-radius:5px";bar.style.cssText="height:9px;background:#a7e3b3;border-radius:5px;width:"+Math.min(100,100*Number(v)/total)+"%";track.append(bar);out.append(track)}}const svg=el("ta-chart"),ns="http://www.w3.org/2000/svg";svg.replaceChildren();function s(t,attrs,txt){const x=document.createElementNS(ns,t);for(const [k,v]of Object.entries(attrs))x.setAttribute(k,v);if(txt!==undefined)x.textContent=txt;svg.append(x);return x}const hist=series.get(el("ta-series").value).slice().sort((a,b)=>a.year-b.year),max=Math.max(1,...hist.map(r=>Number(r.world[2]))),x=r=>55+(r.year-1999)*27,y=r=>200-170*Number(r.world[2])/max;s("path",{d:"M55 30 V200 H757",stroke:"#71818b",fill:"none"});s("text",{x:5,y:25,fill:"#b4c5ce","font-size":12},fmt(max));s("text",{x:25,y:200,fill:"#b4c5ce","font-size":12},"0");for(const yr of [1999,2005,2010,2015,2020,2025])s("text",{x:55+(yr-1999)*27,y:224,fill:"#b4c5ce","font-size":12,"text-anchor":"middle"},yr);s("polyline",{points:hist.map(r=>x(r)+","+y(r)).join(" "),fill:"none",stroke:"#a7e3b3","stroke-width":3});for(const r of hist){const c=s("circle",{cx:x(r),cy:y(r),r:r.year===g.year?6:3,fill:r.year===g.year?"#e7c284":"#a7e3b3"});const title=document.createElementNS(ns,"title");title.textContent=r.year+": "+r.world[2]+" million USD · CSV record "+r.world[0];c.append(title)}}
el("ta-series").onchange=years;el("ta-year").onchange=draw;el("ta-method").textContent=JSON.stringify({source:A.source_raw_sha256,limits:A.limits,max_gap:A.max_absolute_difference_million_usd},null,2);el("ta-export").onclick=()=>{const u=URL.createObjectURL(new Blob([JSON.stringify({selected:current(),history:series.get(el("ta-series").value),source_sha256:A.source_raw_sha256,limits:A.limits},null,2)],{type:"application/json"})),a=n("a","");a.href=u;a.download="evercraft-food-import-series.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000)};years()})();</script>"""

def render(doc):
    html=integrated(doc).decode()
    require(html.count('<section id="trade-source">')==1 and html.count("</html>")==1,"template mismatch")
    return html.replace('<section id="trade-source">',SECTION+'<section id="trade-source">').replace("</nav>",'<a href="#trade-analysis">Global origins</a></nav>').replace("</html>",JS+"</html>").encode()

def self_test():
    r=[[1,HEADER],[2,["Coffee","WORLD","Million $","Coffee","Foods","1","2025","10"]],[3,["Coffee","BRAZIL","Million $","Coffee","Foods","2","2025","6"]],[4,["Coffee","REST OF WORLD","Million $","Coffee","Foods","3","2025","3.9"]],[5,["Coffee","WORLD (Quantity)","1,000 mt","Coffee","Foods","4","2025","2"]]]
    q=qualify(r);g=q["groups"][0]
    require(g["difference_million_usd"]=="0.1" and g["share_available"] and len(g["suppliers"])==2 and g["world_quantity"]==[[5,"1,000 mt","2"]],"denominator or quantity fixture")
    for bad in (r[:1]+r[2:],r+[[6,r[2][1]]]):
        try:qualify(bad)
        except ValueError:pass
        else:raise AssertionError("invalid scope accepted")
    require(b'id="trade-analysis"' in render({"trade_analysis":{}}),"integration missing")
    replay=parse(b"A,B\n1,2\nNotes\n")
    persisted=json.loads(encoded(replay))
    require(persisted["width_counts"]!=replay["width_counts"],"fixture must reproduce JSON key-type mismatch")
    verify_csv_replay(persisted,replay)
    for field in ("width_counts","records","first_records","record_count"):
        bad=json.loads(encoded(replay))
        del bad[field]
        try:verify_csv_replay(bad,replay)
        except ValueError as e:require(field in str(e),"missing mismatch diagnostic")
        else:raise AssertionError("missing source field accepted")
    bad=json.loads(encoded(replay));bad["records"][1][1][1]="changed"
    try:verify_csv_replay(bad,replay)
    except ValueError:pass
    else:raise AssertionError("altered CSV row accepted")
    bad=json.loads(encoded(replay));bad["width_counts"]["2"]+=1
    try:verify_csv_replay(bad,replay)
    except ValueError:pass
    else:raise AssertionError("altered histogram accepted")
    print("FOOD_TRADE_ANALYSIS_SELF_TEST PASS")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--root",type=Path,default=ROOT);p.add_argument("--self-test",action="store_true");a=p.parse_args()
    if a.self_test:self_test();return
    doc=load(a.root);q=doc["trade_analysis"];page=render(doc);h=sha(page);b=encoded(doc);out=a.root/"consumer"/h/"index.html"
    write_once(out,page);write_once(out.parent/"evidence.json",b)
    print(json.dumps({"status":"local_consumer_trade_analysis_built","path":str(out),"html_sha256":h,"evidence_sha256":sha(b),"source_rows_replayed":q["source_data_rows"],"commodity_series":q["commodity_series"],"commodity_year_groups":len(q["groups"]),"named_source_labels":q["named_source_labels"],"reconciliation_differences":q["nonzero_reconciliation_differences"],"publication":"held","runtime_dispatched":False},indent=2))
if __name__=="__main__":main()
