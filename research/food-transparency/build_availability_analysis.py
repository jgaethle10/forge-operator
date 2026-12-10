#!/usr/bin/env python3
"""Replay five ERS availability captures and expose selected explicitly scoped histories."""
import argparse
from collections import defaultdict
from decimal import Decimal
import json
import os
from pathlib import Path
import re
from collect_fda import sha, encoded, write_once
from collect_regional_census import ROOT
from build_availability_front import parse, checked, require, render as render_availability

HOME="4e5dc28ccc994342bc68b85aabb084f10c47711d9f16c1f64f4d038329c73ba9"
EVIDENCE="aa50623c2d45db80780f00f2f665df3062ce6178006c72133f1af0ff22babc6d"
RECEIPT="dd681724cf4c2d09b91e2f4af0bed9ea9a48a44700e9b5bf752931b1ca0cf6b7"
PINS={
"meat":("0848ba83ea70a8794b5b25d98442694192ae3a0c9d0964c7128a492e285e9866",3956),
"sweeteners":("bd96e269175ecac4c4b411f69171bc31cb4a2fc6cb00c35a1ab7e8919a8fd1ce",6830),
"produce":("ecc62a830925b02b45a79c7d66fc85db8ee003a3733e01eedaf733b7b6b6105c",885),
"grains":("6528e80e41c7f487071d85e039adc71724fc09989283bfcb7d91b8b129cf283c",6497),
"calories":("ced7c36a47be0b9b8d72ddfb6f491075fbbb94de2a15942029c8053c35983b06",73)}
MEAT="Red meat, poultry, and fish (boneless weight): Per capita availability"
SWEET="Caloric sweeteners, per capita availability "
PRODUCE="Fruits and vegetables (fresh weight equivalent): Per capita availability"
GRAIN="Flour and cereal products: Per capita availability"
SPEC=[
("meat",MEAT,"Red meat-Beef-Pounds","Beef","lb/person/year, boneless weight",1909,2021),
("meat",MEAT,"Red meat-Pork-Pounds","Pork","lb/person/year, boneless weight",1909,2021),
("meat",MEAT,"Poultry-Chicken-Pounds","Chicken","lb/person/year, boneless weight",1909,2021),
("sweeteners",SWEET,"Caloric sweeteners-Cane and beet sugar deliveries-Refined-Pounds, dry weight","Refined cane and beet sugar","lb/person/year, dry weight",1966,2023),
("sweeteners",SWEET,"Caloric sweeteners-Corn sweeteners-HFCS-Pounds, dry weight","High-fructose corn syrup","lb/person/year, dry weight",1966,2023),
("sweeteners",SWEET,"Caloric sweeteners-Total caloric sweeteners-Pounds, dry weight","Total caloric sweeteners","lb/person/year, dry weight",1966,2023),
("produce",PRODUCE,"Fruit-Fresh-Pounds","Fresh fruit","lb/person/year, fresh weight equivalent",1970,2021),
("produce",PRODUCE,"Fruit-Processing-Total processed fruit-Pounds","Processed fruit","lb/person/year, fresh weight equivalent",1970,2021),
("produce",PRODUCE,"Vegetables-Fresh-Pounds","Fresh vegetables","lb/person/year, fresh weight equivalent",1970,2021),
("produce",PRODUCE,"Vegetables-Processing-Total processed vegetables-Pounds","Processed vegetables","lb/person/year, fresh weight equivalent",1970,2021),
("grains",GRAIN,"Wheat flour-Total-Pounds ","Wheat flour","lb/person/year",1967,2022),
("grains",GRAIN,"Corn products-Total-Pounds ","Corn products","lb/person/year",1967,2022)]
CAL=["Year","Meat, eggs, and nuts","Dairy","Fruit","Vegetables","Flour and cereal products**","Added fats and oils and dairy fats*","Sugar and sweeteners (Added)","Total"]
MISSING={"","-","--","*","NA"}

def number(token):
    t=token.strip()
    if t in MISSING:return None
    require(bool(re.fullmatch(r"(?:\d+(?:\.\d+)?|\d{1,3}(?:,\d{3})+)(?:[Ee][+-]?\d+)?",t)),"unqualified numeric token: "+repr(token))
    v=Decimal(t.replace(",",""))
    require(v.is_finite() and v>=0,"invalid numeric value")
    return str(v)

def point(year,token,record,column):
    return {"year":year,"source_value":token,"value":number(token),"record":record,"column":column}

def qualify(av):
    by={s["id"]:s for s in av["sources"]}
    require(set(by)==set(PINS) and len(av["sources"])==5,"source inventory mismatch")
    series=[]; inventory={}
    for ident in ("meat","sweeteners","produce","grains"):
        rec=by[ident]["table"]["records"]
        require(rec[0]==[1,["Commodity","Year","Attribute","Value"]],"four-column header mismatch")
        groups=defaultdict(dict)
        for expected,(i,x) in enumerate(rec[1:],2):
            require(i==expected and len(x)==4 and x[1].isdigit(),"unexpected source record")
            c,y,a,v=x;y=int(y)
            require(1909<=y<=2023 and y not in groups[c,a],"duplicate or invalid series-year")
            groups[c,a][y]=(i,v)
        inventory[ident]={"data_rows":len(rec)-1,"source_series":len(groups),"first_year":min(y for v in groups.values() for y in v),"last_year":max(y for v in groups.values() for y in v)}
        for src,c,a,label,unit,first,last in SPEC:
            if src!=ident:continue
            points=groups.get((c,a),{})
            require(set(points)==set(range(first,last+1)),"selected series coverage mismatch: "+label)
            series.append({"source_id":ident,"label":label,"commodity":c,"attribute":a,"unit":unit,"measure":"food availability","source_sha256":PINS[ident][0],"points":[point(y,points[y][1],points[y][0],4) for y in sorted(points)],"breaks":[],"notes":[]})
    rec=by["calories"]["table"]["records"]
    require(rec[1][1][:9]==CAL and all(len(x)==32 and i==j for j,(i,x) in enumerate(rec,1)),"calorie layout mismatch")
    annual={}
    notes=[]
    for i,x in rec[2:]:
        if re.fullmatch(r"\d{4}\*?",x[0]):
            y=int(x[0].rstrip("*"))
            require(y not in annual and 1970<=y<=2017 and not any(x[9:]),"invalid calorie year")
            annual[y]=(i,x)
        elif any(x):notes.append([i,x])
    require(set(annual)==set(range(1970,2018)) and annual[2000][1][0]=="2000*","calorie coverage mismatch")
    gaps=[]
    for y,(i,x) in sorted(annual.items()):
        v=[number(t) for t in x[1:9]]
        if y<=2010:
            require(all(t is not None for t in v),"unexpected calorie gap")
            gap=Decimal(v[-1])-sum(map(Decimal,v[:-1]))
            require(abs(gap)<=2,"calorie rounding reconciliation mismatch")
            gaps.append([y,str(gap),i])
        else:require(v[-1] is None and v[5] is None,"unavailable calorie total unexpectedly populated")
    for j,label in enumerate(CAL[1:],1):
        series.append({"source_id":"calories","label":label,"commodity":"Loss-adjusted food availability","attribute":label,"unit":"kcal/person/day","measure":"loss-adjusted availability estimate","source_sha256":PINS["calories"][0],"points":[point(y,x[j],i,j+1) for y,(i,x) in sorted(annual.items())],"breaks":[2000,2011],"notes":["2000 reporting change affects fats/oils and totals; lines split at 2000 and 2011.","Rice excluded from flour/cereal estimates after 2010. Total and added fats/oils unavailable after 2010."]})
    inventory["calories"]={"annual_rows":len(annual),"source_columns":8,"first_year":1970,"last_year":2017,"last_total_year":2010,"total_reconciliation":gaps,"source_notes":notes}
    require(len(series)==20,"selected series count mismatch")
    return {"series":series,"inventory":inventory,"source_receipt_sha256":RECEIPT,"raw_csv_records":sum(len(s["table"]["records"]) for s in av["sources"]),"limits":["Selected exact series only; other source rows are retained in the raw explorer.","Availability and loss-adjusted availability are not measured intake.","Do not sum overlapping series, substitute missing values with zero, or compare incompatible weight bases.","Calorie components and totals are source-reported rounded estimates; small differences retained.","No extrapolation, interpolation or causal inference."]}

def load(root):
    old=root/"consumer"/HOME
    html=checked(old/"index.html",HOME)
    doc=json.loads(checked(old/"evidence.json",EVIDENCE))
    tag=b'<script id="data" type="application/json">'
    require(html.count(tag)==1 and encoded(json.loads(html.split(tag,1)[1].split(b"</script>",1)[0]))==encoded(doc),"consumer payload mismatch")
    av=json.loads(checked(root/"availability"/"receipts"/(RECEIPT+".json"),RECEIPT))
    require(av==doc["availability"] and doc["availability_receipt_sha256"]==RECEIPT,"availability receipt mismatch")
    require(len(av["sources"])==5 and {s["id"] for s in av["sources"]}==set(PINS),"source set mismatch")
    for s in av["sources"]:
        digest,count=PINS[s["id"]]
        require(s["source"]["sha256"]==digest and s["table"]["record_count"]==count,"source pin mismatch")
        parsed=parse(checked(root/"availability"/"raw"/(digest+".csv"),digest))
        require(encoded(parsed)==encoded(s["table"]),"raw CSV replay mismatch: "+s["id"])
    q=qualify(av)
    require(q["raw_csv_records"]==18241 and [q["inventory"][s]["source_series"] for s in ("meat","sweeteners","produce","grains")]==[35,116,17,83],"source inventory count mismatch")
    doc["availability_analysis"]=q
    return doc

SECTION=r"""<section id="history-analysis"><h2>America's changing food supply</h2><p>Selected source-qualified USDA ERS histories. Some extend to 1909. These charts describe national availability, not what each American actually ate.</p><div class="grid" id="ha-stats"></div><label>Historical measure <select id="ha-select" style="max-width:100%"></select></label><p id="ha-unit"></p><div class="grid" id="ha-summary"></div><svg id="ha-chart" viewBox="0 0 800 260" role="img" aria-label="Selected annual availability values" style="width:100%;background:#101923;border-radius:8px"></svg><p id="ha-note" class="warn"></p><label>Inspect year <select id="ha-year"></select></label><p id="ha-point"></p><button id="ha-export">Export selected historical series</button><details><summary>Evidence and methodology</summary><pre id="ha-lineage"></pre></details></section>"""
JS=r"""<script>(()=>{"use strict";const A=JSON.parse(document.getElementById("data").textContent).availability_analysis,e=x=>document.getElementById(x),n=(t,v)=>{const x=document.createElement(t);x.textContent=v;return x},fmt=x=>Number(x).toLocaleString("en-US",{maximumFractionDigits:2}),valid=p=>p.value!==null;function card(v,k){const c=n("div","");c.className="card";const b=n("div",v);b.className="big";c.append(b,n("p",k));return c}for(const [v,k] of [[fmt(A.raw_csv_records),"Raw CSV records"],[A.series.length,"Selected series"],[1909,"Earliest source year"]])e("ha-stats").append(card(v,k));A.series.forEach((s,i)=>{const o=n("option",s.label+" · "+s.measure);o.value=i;e("ha-select").append(o)});const selected=()=>A.series[Number(e("ha-select").value)];function inspect(){const s=selected(),p=s.points.find(p=>p.year===Number(e("ha-year").value));e("ha-point").textContent=p.year+": "+(valid(p)?p.source_value+" "+s.unit:"Not available (original token "+JSON.stringify(p.source_value)+")")+" · CSV record "+p.record+", column "+p.column}
function draw(){const s=selected(),v=s.points.filter(valid),a=v[0],b=v[v.length-1];e("ha-unit").textContent=s.unit+" · "+s.measure;e("ha-summary").replaceChildren(card(fmt(a.value),a.year+" first reported"),card(fmt(b.value),b.year+" last reported"),card(s.points.length-v.length,"Missing years"));e("ha-note").textContent=s.notes.join(" ")||"No missing values are imputed. Different measurement bases must not be combined.";const yr=e("ha-year");yr.replaceChildren();for(const p of s.points.slice().reverse()){const o=n("option",p.year+(valid(p)?"":" · unavailable"));o.value=p.year;yr.append(o)}inspect();const svg=e("ha-chart"),ns="http://www.w3.org/2000/svg";svg.replaceChildren();const lo=s.points[0].year,hi=s.points[s.points.length-1].year,max=Math.max(1,...v.map(p=>Number(p.value))),x=p=>68+690*(p.year-lo)/Math.max(1,hi-lo),y=p=>210-175*Number(p.value)/max;function shape(t,attrs,txt){const z=document.createElementNS(ns,t);for(const [k,v]of Object.entries(attrs))z.setAttribute(k,v);if(txt!==undefined)z.textContent=txt;svg.append(z);return z}shape("path",{d:"M68 35 V210 H758",stroke:"#71818b",fill:"none"});for(const [v,yy]of [[max,35],[0,210]])shape("text",{x:5,y:yy,fill:"#b4c5ce","font-size":12},fmt(v));for(const year of [...new Set([lo,Math.round((lo+hi)/2),hi])])shape("text",{x:x({year}),y:235,fill:"#b4c5ce","font-size":12,"text-anchor":"middle"},year);let segment=[];function flush(){if(segment.length>1)shape("polyline",{points:segment.map(p=>x(p)+","+y(p)).join(" "),stroke:"#a7e3b3","stroke-width":3,fill:"none"});segment=[]}for(const p of s.points){if(!valid(p)||s.breaks.includes(p.year))flush();if(valid(p)){segment.push(p);const dot=shape("circle",{cx:x(p),cy:y(p),r:2.6,fill:"#a7e3b3"}),t=document.createElementNS(ns,"title");t.textContent=p.year+": "+p.source_value+" · row "+p.record;dot.append(t)}}flush();e("ha-lineage").textContent=JSON.stringify({source_sha256:s.source_sha256,commodity:s.commodity,attribute:s.attribute,unit:s.unit,receipt:A.source_receipt_sha256,limits:A.limits,notes:s.notes},null,2)}e("ha-select").onchange=draw;e("ha-year").onchange=inspect;e("ha-export").onclick=()=>{const a=n("a",""),u=URL.createObjectURL(new Blob([JSON.stringify({series:selected(),limits:A.limits,receipt:A.source_receipt_sha256},null,2)],{type:"application/json"}));a.href=u;a.download="evercraft-food-availability-series.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000)};draw()})();</script>"""

def render(doc):
    h=render_availability(doc).decode()
    require(h.count('<section id="availability">')==1 and h.count("</html>")==1,"template mismatch")
    return h.replace('<section id="availability">',SECTION+'<section id="availability">').replace("</nav>",'<a href="#history-analysis">Food history</a></nav>').replace("</html>",JS+"</html>").encode()

def self_test():
    require(number("0")=="0" and number("2,501")=="2501" and number("NA") is None and number(" --  ") is None and number("1.00E-09")=="1.00E-9","numeric fixture")
    for bad in ("-1","NaN","1,2","unknown"):
        try:number(bad)
        except ValueError:pass
        else:raise AssertionError("invalid number accepted")
    require(point(2000,"NA",36,9)["value"] is None,"missing converted")
    require(len(SPEC)==12 and len({(s[0],s[1],s[2]) for s in SPEC})==12,"series selection")
    require(b'id="history-analysis"' in render({"availability_analysis":{}}),"integration missing")
    print("FOOD_AVAILABILITY_ANALYSIS_SELF_TEST PASS")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--root",type=Path,default=ROOT);p.add_argument("--self-test",action="store_true");a=p.parse_args()
    if a.self_test:self_test();return
    doc=load(a.root);q=doc["availability_analysis"];page=render(doc);h=sha(page);b=encoded(doc)
    require(len(page)<=96*1024*1024 and len(b)<=192*1024*1024,"output bound")
    out=a.root/"consumer"/h/"index.html";write_once(out,page);write_once(out.parent/"evidence.json",b)
    print(json.dumps({"status":"local_consumer_availability_analysis_built","path":str(out),"html_sha256":h,"evidence_sha256":sha(b),"csv_records_replayed":q["raw_csv_records"],"selected_series":len(q["series"]),"calorie_last_total_year":2010,"publication":"held","runtime_dispatched":False},indent=2))
if __name__=="__main__":main()
