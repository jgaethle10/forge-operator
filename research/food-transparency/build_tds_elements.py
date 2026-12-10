#!/usr/bin/env python3
"""Historical FDA Total Diet Study elements: preserve observations, not risk scores."""
import argparse
import csv
from collections import Counter
from datetime import datetime, timezone
import io
import json
import os
from pathlib import Path
import re
import urllib.request
from urllib.parse import urlparse
from collect_fda import sha, encoded, write_once
from collect_regional_census import ROOT

DATA="https://www.fda.gov/media/159750/download?attachment="
KEY="https://www.fda.gov/media/159746/download?attachment="
DOC="https://www.fda.gov/food/fda-total-diet-study-tds/fda-total-diet-study-tds-results"
COLS=["FiscalYear","CalendarYear","Collection","TDSFoodNumber","TDSFoodDescription","Season","TDSFoodListType","Region","Analyte","Units","Concentration","ReportingLimit"]
MAX=64*1024*1024
MAX_ROWS=500000

def require(ok,msg):
    if not ok: raise ValueError(msg)

def allowed(url):
    p=urlparse(url)
    return p.scheme=="https" and p.hostname in ("www.fda.gov","fda.gov") and p.username is None and p.password is None and p.port in (None,443)

class Redirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        require(allowed(newurl),"unapproved source redirect")
        return super().redirect_request(req,fp,code,msg,headers,newurl)

def capture(root,url,ext):
    require(allowed(url),"unapproved source")
    req=urllib.request.Request(url,headers={"User-Agent":"EvercraftFoodTransparency/0.21"})
    with urllib.request.build_opener(Redirect()).open(req,timeout=120) as res:
        require(allowed(res.geturl()),"unapproved final source")
        raw=res.read(MAX+1);final=res.geturl()
    require(0<len(raw)<=MAX,"source size outside bound")
    h=sha(raw);write_once(root/"raw"/(h+ext),raw)
    return raw,{"requested_url":url,"final_url":final,"sha256":h,"bytes":len(raw),"retrieved_at_utc":datetime.now(timezone.utc).isoformat()}

def norm(s):
    return re.sub(r"[^a-z0-9]","",s.casefold())

def parse(raw):
    # Only parse a header matching the published data dictionary; no inferred column offsets.
    try: text=raw.decode("utf-8-sig")
    except UnicodeDecodeError: text=raw.decode("cp1252")
    candidates=[]
    for sep in ("\t","|",",",";"):
        reader=csv.reader(io.StringIO(text,newline=""),delimiter=sep,strict=True)
        try: header=next(reader)
        except (StopIteration,csv.Error): continue
        if list(map(norm,header))==list(map(norm,COLS)): candidates.append(sep)
    require(len(candidates)==1,"unrecognized source header; raw file preserved for review")
    reader=csv.reader(io.StringIO(text,newline=""),delimiter=candidates[0],strict=True)
    next(reader)
    rows=[]
    for i,r in enumerate(reader,1):
        if not r or all(not s.strip() for s in r): continue
        require(len(r)==len(COLS),"unexpected field count at record "+str(i))
        require(r[0].strip() in ("2018","2019","2020"),"unexpected fiscal year")
        require(bool(re.fullmatch(r"\d+",r[3].strip())) and int(r[3])>0 and r[4].strip() and r[8].strip() and r[9].strip(),"invalid food/analyte/unit identity")
        require(len(rows)<MAX_ROWS,"row limit exceeded")
        # Concentration and reporting limit remain verbatim text: ND, <, blanks,
        # negative codes, scientific notation and unknown tokens are never imputed.
        rows.append([i,*r])
    require(rows,"no observations")
    return rows

def summary(rows):
    return {"observations":len(rows),"food_ids":len({r[4] for r in rows}),
      "analytes":sorted({r[9] for r in rows}),"units":sorted({r[10] for r in rows}),
      "fiscal_year_counts":dict(Counter(r[1] for r in rows))}

HTML=r"""<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'"><title>Evercraft | Inside America's food</title>
<style>:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;background:#0b1119;color:#e9f1ed;font:16px/1.5 system-ui}main{max-width:1220px;margin:auto;padding:24px}h1{font-size:clamp(32px,5vw,54px);line-height:1.05}p{color:#b4c5ce}.tag,a{color:#a7e3b3}.warn{color:#e7c284}.grid,.controls{display:flex;flex-wrap:wrap;gap:12px}.card,section{background:#15212d;border:1px solid #33434e;border-radius:14px;padding:18px;margin:12px 0}.card{flex:1;min-width:150px}.big{font-size:30px;font-weight:bold;color:#a7e3b3}label{display:grid;gap:5px;color:#b4c5ce}input,select,button{font:inherit;padding:9px;background:#23323e;color:white;border:1px solid #657784;border-radius:8px;max-width:100%}button{cursor:pointer}.scroll{overflow:auto}table{border-collapse:collapse;width:100%}td,th{padding:9px;text-align:left;border-bottom:1px solid #33434e;vertical-align:top}th{color:#b4c5ce}pre{white-space:pre-wrap;overflow-wrap:anywhere}details{margin:12px 0}summary{cursor:pointer}</style>
<main><header><div class="tag">Evercraft · American Food Transparency · Laboratory evidence</div><h1>What has actually been measured in our food?</h1><p>Explore FDA Total Diet Study element observations, FY2018–2020. These are historical food samples, not a current brand or lot test.</p><a id="home">Consumer intelligence home</a></header>
<div class="grid" id="stats"></div><section><h2>Explore analytical observations</h2><p class="warn">Concentration and reporting limits retain the source text and units. A non-detect is not zero, a reporting limit is not a safety threshold, and a measured concentration does not by itself establish a harmful exposure.</p>
<div class="controls"><label>Food description or TDS food ID<input id="food" placeholder="rice, cereal, apple, fish"></label><label>Analyte<select id="analyte"></select></label><label>Fiscal year<select id="year"></select></label><label>Units<select id="unit"></select></label><label>Region as reported<select id="region"></select></label></div>
<p id="count" aria-live="polite"></p><div class="controls"><button id="prev">Previous</button><button id="next">Next</button><button id="save">Export all filtered observations</button></div><div class="scroll"><table><thead><tr><th>Food</th><th>Analyte</th><th>Concentration</th><th>Reporting limit</th><th>Units</th><th>Year / region</th><th>Record</th></tr></thead><tbody id="rows"></tbody></table></div><details open><summary>Selected record and full source fields</summary><pre id="record">Select a record number.</pre></details></section>
<section><h2>Method and provenance</h2><p>These are food-type observations, not guaranteed matches to any grocery product. The full raw response is stored in the local evidence archive. No sample mean, detection rate, exposure estimate, or safety ranking is inferred by this tool.</p><a href="https://www.fda.gov/food/fda-total-diet-study-tds/fda-total-diet-study-tds-results">FDA results and documentation</a> · <a href="https://tdsi.fda.gov/">FDA dashboard (2018–2022)</a><pre id="lineage"></pre></section></main>
<script id="payload" type="application/json">__DATA__</script><script>
(()=>{"use strict";const D=JSON.parse(document.getElementById("payload").textContent),el=x=>document.getElementById(x),n=(tag,v)=>{const e=document.createElement(tag);e.textContent=v;return e},fmt=v=>Number(v).toLocaleString(),val=v=>v===""?"[blank]":v;
if(D.consumer_href)el("home").href=D.consumer_href;else el("home").textContent="Consumer link not configured.";
for(const [v,k] of [[D.summary.observations,"Analytical records"],[D.summary.food_ids,"TDS food identifiers"],[D.summary.analytes.length,"Analyte names"],[Object.keys(D.summary.fiscal_year_counts).length,"Fiscal years"]]){const c=n("div","");c.className="card";const h=n("div",fmt(v));h.className="big";c.append(h,n("p",k));el("stats").append(c)}
for(const [id,i] of [["analyte",9],["year",1],["unit",10],["region",8]]){const a=n("option","All");a.value="";el(id).append(a);for(const v of [...new Set(D.rows.map(r=>r[i]))].sort()){const o=n("option",val(v));o.value=JSON.stringify(v);el(id).append(o)}}
let page=0,filtered=[];const size=40;
function matches(r,id,i){return !el(id).value||JSON.parse(el(id).value)===r[i]}
function filter(){const q=el("food").value.trim().toLowerCase();filtered=D.rows.filter(r=>(r[5].toLowerCase().includes(q)||r[4]===q)&&matches(r,"analyte",9)&&matches(r,"year",1)&&matches(r,"unit",10)&&matches(r,"region",8));page=0;draw()}
function draw(){const body=el("rows");body.replaceChildren();const slice=filtered.slice(page*size,(page+1)*size);el("count").textContent=fmt(filtered.length)+" matching analytical records · "+(filtered.length?page*size+1:0)+"–"+(page*size+slice.length)+" shown";for(const r of slice){const tr=n("tr","");for(const v of [r[5]+" (#"+r[4]+")",r[9],val(r[11]),val(r[12]),r[10],r[1]+" / "+val(r[8])])tr.append(n("td",v));const cell=n("td",""),b=n("button",String(r[0]));b.onclick=()=>{el("record").textContent=JSON.stringify({source_sha256:D.data_source.sha256,source_data_record:r[0],fields:Object.fromEntries(D.columns.map((k,i)=>[k,r[i+1]]))},null,2)};cell.append(b);tr.append(cell);body.append(tr)}el("prev").disabled=page===0;el("next").disabled=(page+1)*size>=filtered.length}
for(const k of ["food","analyte","year","unit","region"])el(k).addEventListener(k==="food"?"input":"change",filter);
el("prev").onclick=()=>{if(page>0)page--;draw()};el("next").onclick=()=>{if((page+1)*size<filtered.length)page++;draw()};
el("save").onclick=()=>{const blob=new Blob([JSON.stringify({schema:D.schema,columns:D.columns,row_layout:D.row_layout,data_source:D.data_source,key_source:D.key_source,limits:D.limits,rows:filtered,exported_count:filtered.length},null,2)],{type:"application/json"}),u=URL.createObjectURL(blob),a=n("a","");a.href=u;a.download="evercraft-tds-elements-filtered.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000)};
el("lineage").textContent=JSON.stringify({data_source:D.data_source,key_source:D.key_source,limits:D.limits,summary:D.summary},null,2);filter();
})();</script></html>"""

def render(doc):
    payload=json.dumps(doc,ensure_ascii=False,separators=(",",":")).replace("<","\\u003c").replace(">","\\u003e").replace("&","\\u0026")
    return HTML.replace("__DATA__",payload).encode()

def self_test():
    raw=("\t".join(COLS)+"\n2018\t2018\tA\t123\tRice\tWinter\tRegional\tWest\tLead\tppb\tND\t1\n2019\t2019\tB\t123\tRice\tSummer\tRegional\tWest\tLead\tppb\t<1\t1\n").encode()
    rows=parse(raw)
    require(len(rows)==2 and rows[0][11]=="ND" and rows[1][11]=="<1" and rows[1][12]=="1","source qualifier altered")
    require(summary(rows)["food_ids"]==1,"food count")
    for invalid in (raw.replace(b"ReportingLimit",b"Other"),raw.replace(b"2018\t",b"2022\t",1),raw.replace(b"\tppb\t",b"\t\t",1)):
        try: parse(invalid)
        except ValueError: pass
        else: raise AssertionError("invalid schema/scope accepted")
    require(b"\\u003c/script\\u003e" in render({"x":"</script>"}),"escaping")
    print("FOOD_TDS_ELEMENTS_SELF_TEST PASS")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--root",type=Path,default=ROOT)
    p.add_argument("--consumer-sha",help="Optional existing consumer HTML SHA256; retained as link")
    p.add_argument("--self-test",action="store_true")
    a=p.parse_args()
    if a.self_test: self_test();return
    root=a.root/"tds-elements"
    pdf,kr=capture(root,KEY,".pdf")
    require(pdf.startswith(b"%PDF-"),"data key not a PDF")
    raw,dr=capture(root,DATA,".txt")
    rows=parse(raw)
    doc={"schema":"evercraft.food-transparency.tds-elements.v1","mission":"FOOD-TRANSPARENCY-001","period":"FY2018–FY2020",
      "source_documentation":DOC,"data_source":dr,"key_source":kr,"columns":COLS,"row_layout":["source_data_record",*COLS],
      "rows":rows,"summary":summary(rows),"limits":["One historical published elements file, not all FDA tests or all years.",
      "Reporting limit is administrative, not a safety threshold. Original concentration tokens are unmodified; non-detects are not zeros.",
      "Region is the sampling region, not ingredient origin. No product, brand, lot or individual exposure match inferred."],"publication":"held","runtime_dispatched":False}
    if a.consumer_sha:
        require(bool(re.fullmatch(r"[a-f0-9]{64}",a.consumer_sha)),"invalid consumer digest")
        require(sha((a.root/"consumer"/a.consumer_sha/"index.html").read_bytes())==a.consumer_sha,"consumer link hash mismatch")
        doc["consumer_href"]="../../consumer/"+a.consumer_sha+"/index.html"
    b=encoded(doc);eh=sha(b);page=render(doc);h=sha(page)
    require(len(page)<=100*1024*1024 and len(b)<=256*1024*1024,"output size bound exceeded")
    out=root/h/"index.html";write_once(out,page);write_once(out.parent/"evidence.json",b)
    print(json.dumps({"status":"local_tds_elements_explorer_built","path":str(out),"html_sha256":h,"evidence_sha256":eh,"summary":doc["summary"],"data_sha256":dr["sha256"],"key_sha256":kr["sha256"],"publication":"held"},indent=2))

if __name__=="__main__":main()
