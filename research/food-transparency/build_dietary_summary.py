#!/usr/bin/env python3
"""Add published weighted USDA dietary recall estimates, separate from availability."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import subprocess
import urllib.request
from urllib.parse import urlparse
from collect_fda import sha, encoded, write_once
from collect_regional_census import ROOT
from build_availability_analysis import render as render_history, checked, require

HOME="cf375e621a87c9b8912c475cddd30dd28ea1102f0c75b37b9a8330e1d2b1a364"
EVIDENCE="3031d498eaeb7b52f3b19c56a246e7db22d3c4f1c4bfdf8d881a136ed3cfae49"
URL="https://www.ars.usda.gov/ARSUserFiles/80400530/pdf/fped/Table_1_FPED_MaleFemale_2123.pdf"
DOC="https://www.ars.usda.gov/northeast-area/beltsville-md-bhnrc/beltsville-human-nutrition-research-center/food-surveys-research-group/docs/fped-data-tables/"
MAX=8*1024*1024
# Column order reviewed against the original eight-page table.
CUP="cup equivalents/day"; OZ="ounce equivalents/day"
SPEC=[
("1a","Fruit",["Total fruit","Citrus, melons, berries (intact)","Other intact fruit","Fruit juice"],[CUP]*4),
("1b","Vegetables",["Total vegetables (excludes beans, peas, lentils)","Total starchy vegetables","Potatoes","Other starchy vegetables","Total red and orange vegetables","Tomatoes","Other red and orange vegetables","Dark green vegetables","Other vegetables"],[CUP]*9),
("1c","Grains",["Total grains","Whole grains","Refined grains"],[OZ]*3),
("1d","Dairy",["Total dairy","Milk (includes soy milk)","Cheese","Yogurt (includes soy yogurt)"],[CUP]*4),
("1e","Protein Foods",["Total protein foods (excludes beans, peas, lentils)","Total meat, poultry, seafood","Meat","Poultry","Cured meat","Seafood low n-3","Seafood high n-3","Organ meat"],[OZ]*8),
("1e","Protein Foods",["Eggs","Nuts and seeds","Soy products (excludes soy milk/yogurt)"],[OZ]*3),
("1f","Beans, Peas, and Lentils",["Beans, peas, lentils as vegetables","Beans, peas, lentils as protein"],[CUP,OZ]),
("1g","Oils and Other Components",["Oils","Solid fats","Added sugars","Alcoholic drinks"],["g/day","g/day","teaspoon equivalents/day","drinks/day"])]
AGES=[("2 - 19",1765),("20 and over",4798),("2 and over",6563)]
# The printed national rows are independent checkpoints on column alignment.
ANCHORS=[("0.98","0.042"),("1.32","0.038"),("6.19","0.082"),("1.43","0.031"),("5.53","0.069"),("0.63","0.020"),("0.12","0.010"),("31.38","0.472")]
CELL=re.compile(r"\s*(?:(#)|(\d+\.\d+)\s*(\*)?\s*\(\s*(\d+\.\d+)\s*\))")

def allowed(u):
    p=urlparse(u)
    return p.scheme=="https" and p.hostname in {"www.ars.usda.gov","ars.usda.gov"} and p.username is None and p.password is None and p.port in (None,443)

class Redirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        require(allowed(newurl),"unapproved source redirect")
        return super().redirect_request(req,fp,code,msg,headers,newurl)

def parse_cells(t):
    out=[]
    while t.strip():
        m=CELL.match(t)
        require(m is not None,"unparsed estimate cell: "+repr(t[:80]))
        suppressed,mean,flag,se=m.groups()
        out.append({"mean":mean,"standard_error":se,"flag":"too_small_to_report" if suppressed else "relative_standard_error_over_30_percent" if flag else None})
        t=t[m.end():]
    return out

def extract_page(text,page):
    table,title,labels,units=SPEC[page-1]
    flat=" ".join(text.split())
    require(re.search(r"Table\s+"+re.escape(table)+r"\.\s*"+re.escape(title),flat,re.I),"table title changed")
    require("2021-August 2023" in flat and "day 1 dietary intake data, weighted" in flat.lower(),"survey scope changed")
    parts=re.split(r"Males\s+and\s+females\s*:",text,flags=re.I)
    require(len(parts)==2,"combined population section missing or ambiguous")
    tail=parts[1]
    rows=[]
    for age,n in AGES:
        pat=re.escape(age).replace(r"\ ",r"\s*")
        hits=re.findall(r"^\s*"+pat+r"\s*\.{2,}\s*(.*?)\s*$",tail,re.M|re.I)
        require(len(hits)==1,"missing or ambiguous age row: "+age)
        raw=hits[0]
        if page==1:
            m=re.match(r"(\d+)\s+",raw)
            require(m and int(m.group(1))==n,"sample size mismatch")
            raw=raw[m.end():]
        cells=parse_cells(raw)
        require(len(cells)==len(labels),"column count changed on page "+str(page))
        for col,(label,unit,cell) in enumerate(zip(labels,units,cells),1):
            rows.append({"table":table,"page":page,"estimate_column":col,"age_group":age,"sex_group":"Males and females","sample_size":n,"component":label,"unit":unit,**cell,"source_row":hits[0]})
    anchor=rows[2*len(labels)]
    require((anchor["mean"],anchor["standard_error"])==ANCHORS[page-1],"national row checkpoint mismatch")
    return rows

def acquire(root):
    req=urllib.request.Request(URL,headers={"User-Agent":"EvercraftFoodTransparency/0.27","Accept":"application/pdf"})
    with urllib.request.build_opener(Redirect()).open(req,timeout=90) as r:
        require(allowed(r.geturl()),"unapproved final source")
        raw=r.read(MAX+1);final=r.geturl()
    require(0<len(raw)<=MAX and raw.startswith(b"%PDF-"),"source is not bounded PDF")
    h=sha(raw);pdf=root/"raw"/(h+".pdf");write_once(pdf,raw)
    info=subprocess.run(["pdfinfo",str(pdf)],check=True,capture_output=True,text=True,timeout=30).stdout
    require(re.search(r"^Pages:\s+8\s*$",info,re.M),"unexpected PDF page count")
    pages=[];rows=[]
    for p in range(1,9):
        text=subprocess.run(["pdftotext","-f",str(p),"-l",str(p),"-layout",str(pdf),"-"],check=True,capture_output=True,timeout=30).stdout
        require(0<len(text)<=1024*1024,"page text bound")
        th=sha(text);write_once(root/"text"/(th+".txt"),text)
        pages.append({"page":p,"sha256":th})
        rows.extend(extract_page(text.decode("utf-8"),p))
    require(len(rows)==111 and len({(x["page"],x["age_group"],x["estimate_column"]) for x in rows})==111,"estimate count mismatch")
    return {"schema":"evercraft.food-transparency.dietary-summary.v1","source":{"url":URL,"final_url":final,"sha256":h,"retrieved_at_utc":datetime.now(timezone.utc).isoformat(),"bytes":len(raw)},"page_text":pages,"period":"August 2021–August 2023","methodology":DOC,"population":"US individuals age 2+, excluding breastfed children; weighted day-one recalls","rows":rows,"limits":["Published aggregate survey estimates, not individual records or laboratory measurements.","Means reflect a reported day, not usual individual intake. Standard errors are retained; no significance tests or new survey weights computed.","Food pattern equivalents differ from physical food weight. Do not sum overlapping age groups or component totals.","Beans, peas and lentils have alternate vegetable and protein equivalents; not additive. Total vegetables and protein foods exclude them.","Asterisk denotes relative standard error greater than 30%; # denotes nonzero but too small to report. Neither is imputed."],"publication":"held"}

SECTION=r"""<section id="dietary"><h2>What Americans actually report eating</h2><p>USDA What We Eat in America / NHANES, August 2021–August 2023. Weighted day-one recall estimates, age 2 and older, excluding breastfed children. Different from the food supply estimates below.</p><label>Age group <select id="diet-age"></select></label><p id="diet-sample"></p><div class="grid" id="diet-cards"></div><div class="scroll"><table><thead><tr><th>Food component</th><th>Mean per day</th><th>Standard error</th><th>Source page</th></tr></thead><tbody id="diet-rows"></tbody></table></div><p class="warn">Food-pattern equivalents are not physical weight. These are population averages based on dietary recalls, not recommendations, usual individual intake, or brand-specific exposure. Do not add overlapping categories.</p><button id="diet-save">Export selected estimates</button><details><summary>Evidence and methods</summary><pre id="diet-lineage"></pre></details></section>"""
JS=r"""<script>(()=>{"use strict";const D=JSON.parse(document.getElementById("data").textContent).dietary_summary,e=x=>document.getElementById(x),n=(t,v)=>{const a=document.createElement(t);a.textContent=v;return a};for(const age of ["2 and over","2 - 19","20 and over"]){const o=n("option",age);o.value=age;e("diet-age").append(o)}let rows=[];function draw(){rows=D.rows.filter(r=>r.age_group===e("diet-age").value);e("diet-sample").textContent="Survey sample: "+rows[0].sample_size.toLocaleString("en-US")+" · combined males and females";const cards=e("diet-cards"),body=e("diet-rows");cards.replaceChildren();body.replaceChildren();for(const r of rows){const v=r.mean===null?"#":r.mean+(r.flag?"*":"");if(["Total fruit","Total grains","Whole grains","Added sugars","Total dairy","Total vegetables (excludes beans, peas, lentils)"].includes(r.component)){const c=n("div",""),b=n("div",v);c.className="card";b.className="big";c.append(b,n("strong",r.component),n("p",r.unit));cards.append(c)}const tr=n("tr",""),td=n("td",""),a=n("a","Table "+r.table+" / p. "+r.page);a.href=D.source.url+"#page="+r.page;td.append(a);tr.append(n("td",r.component),n("td",v+" "+r.unit),n("td",r.standard_error===null?"Not reported":r.standard_error),td);body.append(tr)}}e("diet-age").onchange=draw;const {rows:all,...meta}=D;e("diet-lineage").textContent=JSON.stringify(meta,null,2);e("diet-save").onclick=()=>{const u=URL.createObjectURL(new Blob([JSON.stringify({...meta,rows},null,2)],{type:"application/json"})),a=n("a","");a.href=u;a.download="evercraft-dietary-estimates.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000)};draw()})();</script>"""

def render(doc):
    h=render_history(doc).decode()
    require(h.count('<section id="history-analysis">')==1 and h.count("</html>")==1,"template changed")
    return h.replace('<section id="history-analysis">',SECTION+'<section id="history-analysis">').replace("</nav>",'<a href="#dietary">Reported intake</a></nav>').replace("</html>",JS+"</html>").encode()

def self_test():
    cells=parse_cells(" 0.10* (0.050)   #   0.00 (0.000)")
    require(cells==[{"mean":"0.10","standard_error":"0.050","flag":"relative_standard_error_over_30_percent"},{"mean":None,"standard_error":None,"flag":"too_small_to_report"},{"mean":"0.00","standard_error":"0.000","flag":None}],"cell fixture")
    text="Table 1c. Grains\nAugust 2021-August 2023\n day 1 dietary intake data, weighted\nMales and females:\n2 - 19.... 6.62 (0.164) 0.83 (0.035) 5.80 (0.143)\n20 and over... 6.06 (0.091) 0.82 (0.045) 5.24 (0.067)\n2 and over... 6.19 (0.082) 0.82 (0.039) 5.37 (0.059)\n"
    require(len(extract_page(text,3))==9,"page fixture")
    for bad in (text.replace("6.19","6.99"),text.replace("0.82 (0.039)",""),text.replace("weighted","unweighted")):
        try:extract_page(bad,3)
        except ValueError:pass
        else:raise AssertionError("changed table accepted")
    require(b'id="dietary"' in render({"dietary_summary":{}}),"integration missing")
    print("FOOD_DIETARY_SUMMARY_SELF_TEST PASS")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--root",type=Path,default=ROOT);p.add_argument("--self-test",action="store_true");a=p.parse_args()
    if a.self_test:self_test();return
    old=a.root/"consumer"/HOME;html=checked(old/"index.html",HOME);doc=json.loads(checked(old/"evidence.json",EVIDENCE))
    tag=b'<script id="data" type="application/json">'
    require(html.count(tag)==1 and encoded(json.loads(html.split(tag,1)[1].split(b"</script>",1)[0]))==encoded(doc),"prior evidence mismatch")
    root=a.root/"dietary-summary";d=acquire(root);b=encoded(d);rh=sha(b);write_once(root/"receipts"/(rh+".json"),b)
    doc["dietary_summary"]=d;doc["dietary_receipt_sha256"]=rh
    page=render(doc);h=sha(page);e=encoded(doc);out=a.root/"consumer"/h/"index.html"
    require(len(page)<=96*1024*1024 and len(e)<=192*1024*1024,"output bound")
    write_once(out,page);write_once(out.parent/"evidence.json",e)
    print(json.dumps({"status":"local_consumer_dietary_summary_built","path":str(out),"html_sha256":h,"evidence_sha256":sha(e),"source_sha256":d["source"]["sha256"],"receipt_sha256":rh,"estimates":len(d["rows"]),"components":37,"age_groups":3,"publication":"held","runtime_dispatched":False},indent=2))
if __name__=="__main__":main()
