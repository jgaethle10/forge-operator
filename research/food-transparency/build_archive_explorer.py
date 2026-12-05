#!/usr/bin/env python3
"""Offline full-archive explorer, preserving the existing preview."""
import argparse
import json
import os
from pathlib import Path
import re
import sqlite3
from collect_fda import sha, write_once

ROOT=Path(os.environ.get("XDG_STATE_HOME",Path.home()/".local/state"))/"evercraft-food-transparency"/"archive"
FIELDS=("recall_number","report_date","classification","fda_status","firm","product","reason","lot","distribution","partition_sha","row_index","row_sha")

def load(root,digest):
    if not re.fullmatch(r"[a-f0-9]{64}",digest):
        raise ValueError("invalid index digest")
    path=root/"indexes"/(digest+".sqlite3")
    if sha(path.read_bytes())!=digest:
        raise ValueError("index hash mismatch")
    matches=[]
    for f in (root/"receipts").glob("*.json"):
        b=f.read_bytes()
        if sha(b)!=f.stem:
            raise ValueError("receipt hash mismatch")
        r=json.loads(b)
        if r.get("index_sha256")==digest and r.get("status")=="bulk_snapshot_indexed" and r.get("mission")=="FOOD-TRANSPARENCY-001":
            matches.append((r["retrieved_at_utc"],f.stem,r))
    if not matches:
        raise ValueError("missing archive receipt")
    _,receipt_sha,r=max(matches,key=lambda x:x[:2])
    con=sqlite3.connect(path.resolve().as_uri()+"?mode=ro&immutable=1",uri=True)
    try:
        if con.execute("PRAGMA integrity_check").fetchone()[0]!="ok":
            raise ValueError("SQLite integrity check failed")
        rows=con.execute("SELECT "+",".join(FIELDS)+" FROM records WHERE identity_status='identified' ORDER BY report_date DESC,partition_sha,row_index").fetchall()
        review=con.execute("SELECT "+",".join(FIELDS)+" FROM records WHERE identity_status='review_required' ORDER BY partition_sha,row_index").fetchall()
        n=con.execute("SELECT count(*) FROM records").fetchone()[0]
        if len(rows)!=r["identified_records"] or len(review)!=r["review_required_records"] or n!=len(rows)+len(review) or n!=r["records"] or n!=r["source_reported_records"]:
            raise ValueError("coverage mismatch")
    finally:
        con.close()
    return {"receipt":r,"receipt_sha256":receipt_sha,"rows":rows,"review":review}

HTML=r"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>American Food Transparency | Archive</title>
<style>
:root{color-scheme:dark;--bg:#101b17;--panel:#192923;--line:#40534a;--gold:#e7c589;--muted:#b8c6ba}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:#f2f4ed;font:15px/1.5 system-ui,sans-serif}main{max-width:1440px;margin:auto;padding:clamp(16px,3vw,42px)}h1{font:clamp(2rem,5vw,4.5rem)/1 Georgia,serif;margin:12px 0}h2{font:1.65rem Georgia,serif}a,summary{color:var(--gold)}.eyebrow{color:var(--gold);letter-spacing:.16em;text-transform:uppercase;font-size:.76rem}p{color:var(--muted)}.metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:24px 0}.metric,aside,.results{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:16px}.metric strong{display:block;color:var(--gold);font:1.8rem Georgia,serif}.controls{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin:20px 0}label{display:flex;flex-direction:column;gap:5px;color:var(--muted)}input,select,button{font:inherit;padding:11px;border-radius:7px;background:#101b17;border:1px solid #718979;color:#f2f4ed}button{cursor:pointer}button:disabled{opacity:.5;cursor:default}button:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid var(--gold)}.workspace{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:15px;align-items:start}.record{display:block;width:100%;text-align:left;margin:7px 0;background:transparent;border:1px solid var(--line);overflow-wrap:anywhere}.record[aria-pressed=true]{border-color:var(--gold);background:#283b30}.record b{display:block;font-size:1rem}.record small{color:var(--muted)}.pagination{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:12px 0}aside{position:sticky;top:12px;max-height:90vh;overflow:auto}dt{color:var(--muted);font-size:.78rem;margin-top:14px}dd{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}details{margin:20px 0}summary{cursor:pointer}@media(max-width:850px){.workspace{grid-template-columns:1fr}aside{position:static;max-height:none}}
</style></head><body><main><header><div class="eyebrow">Evercraft / Research preview / Publication held</div><h1>American Food Transparency</h1><p>Explore the FDA enforcement archive. Historical records are not a real-time safety verdict. Verify current notices and exact affected lots.</p><div class="metrics" id="metrics"></div><p><a href="https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts">Current FDA notices</a> · <a href="https://open.fda.gov/apis/downloads/">Archive documentation</a></p></header>
<section><div class="controls"><label>Search product, company, reason or lot<input id="q" type="search" maxlength="200" placeholder="Try apple"></label><label>Search mode<select id="mode"><option value="word">Whole words / phrase</option><option value="substring">Contains text</option></select></label><label>FDA classification<select id="class"><option value="">All classifications</option></select></label><label>FDA record status<select id="status"><option value="">All statuses</option></select></label><label>Report year<select id="year"><option value="">All years</option></select></label></div>
<div class="workspace"><div class="results"><p id="count" aria-live="polite"></p><div class="pagination"><button id="prev">Previous</button><span id="page"></span><button id="next">Next</button></div><div id="list"></div></div><aside id="detail"><h2>Record details</h2><p>Select a record.</p></aside></div></section>
<details><summary>Unresolved identifiers / evidence review</summary><p>Excluded from searchable identified records; not a safety conclusion.</p><div id="review"></div></details><details><summary>Archive provenance</summary><dl id="provenance"></dl></details><p>Offline preview · no external scripts · no safety scores · publication held.</p></main>
<script type="application/json" id="archive"><!--ARCHIVE_PAYLOAD--></script>
<script>
"use strict";
const D=JSON.parse(document.getElementById("archive").textContent),R=D.receipt;
const $=id=>document.getElementById(id),el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
const show=v=>v===null||v===undefined||v===""?"Not provided":String(v),fmt=v=>Number(v).toLocaleString("en-US");
for(const [label,value] of [["Manifest rows indexed",fmt(R.records)],["Identified records",fmt(R.identified_records)],["Review required",fmt(R.review_required_records)],["FDA export",R.export_date]]){const b=el("div");b.className="metric";b.append(el("strong",value),el("span",label));$("metrics").append(b);}
function options(id,values){for(const v of [...new Set(values.filter(Boolean))].sort().reverse()){const o=el("option",v);o.value=v;$(id).append(o);}}
options("class",D.rows.map(r=>r[2]));options("status",D.rows.map(r=>r[3]));options("year",D.rows.map(r=>String(r[1]||"").match(/^\d{4}/)?.[0]));
function field(dl,label,value){dl.append(el("dt",label),el("dd",show(value)));}
const labels=["Recall number","FDA report date","FDA classification","FDA record status","Recalling firm","Product description","Reported reason","Affected codes / lots","Distribution","Source partition SHA-256","Source row index","Source row SHA-256"];
function details(r){const dl=el("dl");r.forEach((v,i)=>field(dl,labels[i],v));return dl;}
function inspect(r){$("detail").replaceChildren(el("h2",show(r[4])),el("p","Historical source record; confirm current notices and affected lots."),details(r));}
for(const r of D.review)$("review").append(details(r));
for(const [label,value] of [["Receipt SHA-256",D.receipt_sha256],["Index SHA-256",R.index_sha256],["Manifest SHA-256",R.manifest_sha256],["Retrieved UTC",R.retrieved_at_utc],["Coverage",R.scope],["Exact repeated rows",R.exact_repeated_rows]])field($("provenance"),label,value);
const searchable=D.rows.map(r=>[r[0],r[4],r[5],r[6],r[7]].map(v=>String(v||"").toLowerCase()).join("\n"));
function whole(text,q){let i=-1;const word=c=>!!c&&/[\p{L}\p{N}]/u.test(c);while((i=text.indexOf(q,i+1))!==-1){if(!word(text[i-1])&&!word(text[i+q.length]))return true;}return false;}
let hits=[],page=0,selected=-1,timer;const size=30;
function apply(){const q=$("q").value.trim().toLowerCase(),cls=$("class").value,status=$("status").value,year=$("year").value,mode=$("mode").value;hits=[];for(let i=0;i<D.rows.length;i++){const r=D.rows[i];if((!cls||r[2]===cls)&&(!status||r[3]===status)&&(!year||String(r[1]||"").startsWith(year))&&(!q||(mode==="word"?whole(searchable[i],q):searchable[i].includes(q))))hits.push(i);}page=0;selected=-1;$("detail").replaceChildren(el("h2","Record details"),el("p","Select a matching record."));draw();}
function draw(){const pages=Math.max(1,Math.ceil(hits.length/size));$("count").textContent=fmt(hits.length)+" matching identified records";$("page").textContent="Page "+(page+1)+" of "+pages;$("prev").disabled=page===0;$("next").disabled=page+1>=pages;$("list").replaceChildren();for(const i of hits.slice(page*size,(page+1)*size)){const r=D.rows[i],b=el("button");b.className="record";b.setAttribute("aria-pressed",String(i===selected));b.append(el("b",String(r[5]||"Not provided").slice(0,180)),el("small",[r[0],r[1],r[2],r[3],r[4]].map(show).join(" · ")));b.onclick=()=>{selected=i;inspect(r);for(const e of $("list").children)e.setAttribute("aria-pressed",String(e===b));if(matchMedia("(max-width:850px)").matches)$("detail").scrollIntoView({block:"start"});};$("list").append(b);}}
$("prev").onclick=()=>{page--;draw();};$("next").onclick=()=>{page++;draw();};$("q").addEventListener("input",()=>{clearTimeout(timer);timer=setTimeout(apply,160);});for(const id of ["mode","class","status","year"])$(id).addEventListener("change",apply);apply();
</script></body></html>"""

def render(data):
    payload=json.dumps(data,ensure_ascii=True,separators=(",",":")).replace("<",r"\u003c")
    page=HTML.replace("<!--ARCHIVE_PAYLOAD-->",payload,1).encode()
    if len(page)>128*1024*1024:
        raise ValueError("preview exceeds bound")
    return page

def self_test():
    data={"receipt":{"records":2},"receipt_sha256":"fixture","rows":[["</script><script>alert(1)</script>"]],"review":[[None]]}
    page=render(data)
    assert b"</script><script>alert(1)</script>" not in page
    payload=page.split(b'<script type="application/json" id="archive">',1)[1].split(b"</script>",1)[0]
    assert json.loads(payload)==data
    try:
        load(ROOT,"invalid")
    except ValueError:
        pass
    else:
        raise AssertionError("invalid digest accepted")
    print("FOOD_ARCHIVE_EXPLORER_SELF_TEST PASS")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test",action="store_true")
    p.add_argument("--root",type=Path,default=ROOT)
    p.add_argument("--index-sha")
    a=p.parse_args()
    if a.self_test:
        self_test()
        return
    if not a.index_sha:
        p.error("provide --index-sha")
    data=load(a.root,a.index_sha)
    page=render(data)
    digest=sha(page)
    path=a.root/"explorer"/digest/"index.html"
    write_once(path,page)
    print(json.dumps({"status":"offline_archive_explorer_built","identified":len(data["rows"]),"review_required":len(data["review"]),"html_sha256":digest,"html_bytes":len(page),"path":str(path),"publication":"held"},indent=2))

if __name__=="__main__":
    main()
