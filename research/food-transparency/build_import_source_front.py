#!/usr/bin/env python3
"""USDA ERS import source canary and integrated consumer research table."""
import argparse
import csv
from collections import Counter
from datetime import datetime, timezone
import io
import json
import os
from pathlib import Path
from urllib.parse import urlparse
import urllib.request
from collect_fda import sha, encoded, write_once
from collect_regional_census import ROOT
from build_chemistry_front import build, checked

URL="https://www.ers.usda.gov/media/6495/summary-data-on-annual-food-imports-values-and-volume-by-food-category-and-source-country.csv?v=25929"
DOC="https://www.ers.usda.gov/data-products/us-food-imports"
METHOD="https://www.ers.usda.gov/data-products/us-food-imports/documentation"
HOME="0b788a2aa561d30178b8e422094dc05522aee8be164c21e442b8e48851bc83fb"
EVIDENCE="80ac0202977c186eee6b787ca2e30cd0553bf8b00bd6191950d435a896e892ad"
MAX=8*1024*1024

def require(ok,msg):
    if not ok: raise ValueError(msg)

def allowed(url):
    p=urlparse(url)
    return p.scheme=="https" and p.hostname in {"ers.usda.gov","www.ers.usda.gov"} and p.username is None and p.password is None and p.port in (None,443)

class Redirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        require(allowed(newurl),"unexpected redirect")
        return super().redirect_request(req,fp,code,msg,headers,newurl)

def acquire(root):
    require(allowed(URL),"unapproved source")
    req=urllib.request.Request(URL,headers={"User-Agent":"EvercraftFoodTransparency/0.23","Accept":"text/csv,application/octet-stream"})
    with urllib.request.build_opener(Redirect()).open(req,timeout=90) as res:
        require(allowed(res.geturl()),"unexpected final source")
        raw=res.read(MAX+1)
        final=res.geturl()
        content_type=res.headers.get("Content-Type")
    require(0<len(raw)<=MAX,"source byte bound")
    h=sha(raw);write_once(root/"raw"/(h+".csv"),raw)
    return raw,{"requested_url":URL,"final_url":final,"sha256":h,"bytes":len(raw),"content_type":content_type,"retrieved_at_utc":datetime.now(timezone.utc).isoformat()}

def parse(raw):
    try: text=raw.decode("utf-8-sig");encoding="utf-8-sig"
    except UnicodeDecodeError: text=raw.decode("cp1252");encoding="cp1252"
    require("\x00" not in text and not text.lstrip().startswith(("<","{","[")),"not a CSV text source")
    rows=[]
    widths=Counter()
    for i,r in enumerate(csv.reader(io.StringIO(text,newline=""),strict=True),1):
        require(i<=100000 and len(r)<=250 and all(len(s)<=100000 for s in r),"CSV structure bound")
        rows.append([i,r])
        widths[len(r)]+=1
    require(len(rows)>1 and any(len(r)>1 for _,r in rows),"no tabular data")
    return {"encoding":encoding,"records":rows,"record_count":len(rows),
        "width_counts":dict(sorted(widths.items())),"first_records":rows[:15],
        "interpretation":"raw CSV record inventory; headers, tables, units, footnotes and aggregate relationships await schema qualification"}

SECTION=r"""<section id="trade-source"><h2>Follow the food imports</h2><p>USDA Economic Research Service · annual U.S. food imports · source file released April 8, 2026.</p><p class="warn">This is a raw source explorer. Multiple tables, headers, units and totals may coexist. Do not sum rows or equate imports with consumption or a particular grocery product's origin. Numeric interpretation awaits schema qualification.</p><p id="trade-status"></p><p><a href="https://www.ers.usda.gov/data-products/us-food-imports">Official dataset</a> · <a href="https://www.ers.usda.gov/data-products/us-food-imports/documentation">Documentation</a></p><label>Search original CSV cells<br><input id="trade-q" placeholder="Country, food, year or source text"></label><p id="trade-count"></p><div class="scroll"><table><thead><tr><th>CSV record</th><th>Original cell values in source order</th></tr></thead><tbody id="trade-rows"></tbody></table></div><p><button id="trade-prev">Previous</button> <button id="trade-next">Next</button> <button id="trade-export">Export filtered source records</button></p><details><summary>Capture receipt and file structure</summary><pre id="trade-lineage"></pre></details></section>"""
JS=r"""<script>(()=>{const T=JSON.parse(document.getElementById("data").textContent).trade_source,el=x=>document.getElementById(x),n=(t,v)=>{const x=document.createElement(t);x.textContent=v;return x},fmt=x=>x.toLocaleString("en-US");let page=0,rows=T.records;const size=30;el("trade-status").textContent=fmt(T.record_count)+" CSV records, including possible headings and notes · "+T.status.replaceAll("_"," ");function draw(){const out=el("trade-rows");out.replaceChildren();const s=rows.slice(page*size,(page+1)*size);for(const [i,cells] of s){const tr=n("tr",""),td=n("td",""),pre=n("pre",JSON.stringify(cells));pre.style.margin="0";td.append(pre);tr.append(n("td",String(i)),td);out.append(tr)}el("trade-count").textContent=fmt(rows.length)+" matching records · "+(rows.length?page*size+1:0)+"–"+(page*size+s.length)+" shown";el("trade-prev").disabled=page===0;el("trade-next").disabled=(page+1)*size>=rows.length}el("trade-q").oninput=()=>{const q=el("trade-q").value.trim().toLowerCase();rows=T.records.filter(r=>r[1].some(c=>c.toLowerCase().includes(q)));page=0;draw()};el("trade-prev").onclick=()=>{if(page>0)page--;draw()};el("trade-next").onclick=()=>{if((page+1)*size<rows.length)page++;draw()};const {records,...meta}=T;el("trade-lineage").textContent=JSON.stringify(meta,null,2);el("trade-export").onclick=()=>{const a=n("a",""),u=URL.createObjectURL(new Blob([JSON.stringify({...meta,records:rows,exported_count:rows.length},null,2)],{type:"application/json"}));a.href=u;a.download="evercraft-ers-import-records.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000)};draw()})();</script>"""

def integrated(doc):
    html=build(doc).decode()
    require(html.count('<section id="products">')==1 and html.count("</html>")==1,"consumer template mismatch")
    return html.replace('<section id="products">',SECTION+'<section id="products">').replace("</nav>",'<a href="#trade-source">Import records</a></nav>').replace("</html>",JS+"</html>").encode()

def self_test():
    r=parse(b'Food,Country,Value\n"Fruit, fresh",Mexico,0\nNotes,,\n\n')
    require(r["record_count"]==4 and r["records"][1]==[2,["Fruit, fresh","Mexico","0"]] and r["records"][3]==[4,[]],"CSV preservation")
    for bad in (b"<html>error</html>",b"not csv",b'a,b\n"unterminated'):
        try: parse(bad)
        except (ValueError,csv.Error): pass
        else: raise AssertionError("invalid source accepted")
    require(b'id="trade-source"' in integrated({"trade_source":{}}),"missing integration")
    print("FOOD_IMPORT_SOURCE_SELF_TEST PASS")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--root",type=Path,default=ROOT)
    p.add_argument("--self-test",action="store_true")
    a=p.parse_args()
    if a.self_test:self_test();return
    old=a.root/"consumer"/HOME
    html=checked(old/"index.html",HOME)
    doc=json.loads(checked(old/"evidence.json",EVIDENCE))
    start=b'<script id="data" type="application/json">'
    require(html.count(start)==1 and encoded(json.loads(html.split(start,1)[1].split(b"</script>",1)[0]))==encoded(doc),"consumer evidence mismatch")
    root=a.root/"trade-imports"
    raw,ref=acquire(root)
    trade=parse(raw)
    trade.update({"schema":"evercraft.food-transparency.ers-import-source.v1","status":"captured_pending_semantic_qualification","source":ref,"documentation":DOC,"methodology":METHOD,"release_date_as_listed":"2026-04-08","publication":"held"})
    receipt=encoded(trade);rh=sha(receipt)
    write_once(root/"receipts"/(rh+".json"),receipt)
    doc["trade_source"]=trade
    doc["trade_receipt_sha256"]=rh
    page=integrated(doc);h=sha(page);b=encoded(doc)
    out=a.root/"consumer"/h/"index.html"
    require(len(page)<=64*1024*1024 and len(b)<=96*1024*1024,"output bound")
    write_once(out,page);write_once(out.parent/"evidence.json",b)
    print(json.dumps({"status":"local_consumer_import_source_built","path":str(out),"html_sha256":h,"evidence_sha256":sha(b),"raw_sha256":ref["sha256"],"trade_receipt_sha256":rh,"csv_records_including_headers_and_notes":trade["record_count"],"width_counts":trade["width_counts"],"first_records":trade["first_records"],"interpretation":trade["interpretation"],"publication":"held","runtime_dispatched":False},indent=2))

if __name__=="__main__":main()
