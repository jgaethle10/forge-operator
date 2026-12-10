#!/usr/bin/env python3
"""FDA substance inventory acquisition and consumer research explorer."""
import argparse
from collections import defaultdict
import datetime as dt
import json
import os
from pathlib import Path
import re
import urllib.request
import urllib.error
from urllib.parse import urlparse
from collect_fda import sha, encoded, write_once
from collect_regional_census import ROOT
from collect_state_apple_context import Rows
from build_ingredient_index import phrases, key
from build_consumer_front import dataset, render

URL="https://www.hfpappexternal.fda.gov/scripts/fdcc/index.cfm?set=FoodSubstances"
ALL="https://www.hfpappexternal.fda.gov/scripts/fdcc/index.cfm?order=ASC&search=&set=FoodSubstances&showAll=true&sort=Sortterm_ID&type=basic"
TDS="https://www.fda.gov/food/fda-total-diet-study-tds/fda-total-diet-study-tds-results"
MAX=32*1024*1024
HOSTS={"www.hfpappexternal.fda.gov","hfpappexternal.fda.gov"}
def require(ok,msg):
    if not ok: raise ValueError(msg)

class Redirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        p=urlparse(newurl)
        require(p.scheme=="https" and p.hostname in HOSTS and p.username is None and p.port in (None,443),"unexpected redirect")
        return super().redirect_request(req,fp,code,msg,headers,newurl)

def capture(root,url):
    req=urllib.request.Request(url,headers={"User-Agent":"EvercraftFoodTransparency/0.20","Accept":"text/html"})
    with urllib.request.build_opener(Redirect()).open(req,timeout=90) as res:
        raw=res.read(MAX+1);final=res.geturl()
    require(len(raw)<=MAX,"source exceeds byte limit")
    h=sha(raw);write_once(root/"raw"/(h+".html"),raw)
    return raw,{"requested_url":url,"final_url":final,"sha256":h,"retrieved_at_utc":dt.datetime.now(dt.timezone.utc).isoformat()}

def parse(raw):
    from html.parser import HTMLParser
    class Visible(HTMLParser):
        def __init__(self):
            super().__init__(convert_charrefs=True);self.parts=[]
        def handle_data(self,data): self.parts.append(data)
    txt=raw.decode("utf-8",errors="replace")
    v=Visible();v.feed(txt)
    counts=set(re.findall(r"Records\s+Found\s*:\s*([\d,]+)"," ".join(v.parts),re.I))
    require(len(counts)==1,"source count not unambiguous")
    count=int(next(iter(counts)).replace(",",""))
    require(0<count<=10000,"inventory count out of bounds")
    p=Rows();p.feed(txt)
    out=[]
    for i,row in enumerate(p.rows):
        if len(row)!=4 or not re.fullmatch(r"\d{2,9}-\d{2}-\d",row[0]): continue
        require(bool(row[1]),"substance name absent")
        out.append({"identifier":row[0],"identifier_kind":"FDA assigned code" if row[0].startswith("977") and len(row[0].split("-")[0])==6 else "CAS or other ID as displayed",
          "name":row[1],"technical_effect_as_reported":row[2],"cfr_references_as_reported":row[3],
          "source_row_index":i,"source_row_sha256":sha(encoded(row))})
    require(0<len(out)<=count,"inventory row count invalid")
    require(len({(r["identifier"],r["name"]) for r in out})==len(out),"duplicate identity rows need review")
    return count,out

def acquire(root):
    raw,ref=capture(root,URL);total,rows=parse(raw)
    refs=[ref];status="first_page_only";failure=None
    try:
        raw2,ref2=capture(root,ALL);refs.append(ref2)
        n,allrows=parse(raw2)
        require(n==total and len(allrows)==total,"show-all did not reconcile to reported count")
        require(all((r["identifier"],r["name"]) in {(a["identifier"],a["name"]) for a in allrows} for r in rows),"initial page not contained in full capture")
        rows=allrows;status="complete_reported_inventory"
    except (ValueError,OSError) as e:
        failure=type(e).__name__+": "+str(e)[:180]
        print("FDA_SHOW_ALL_HELD="+failure, file=__import__("sys").stderr)
    for r in rows:r["source_sha256"]=refs[-1 if status=="complete_reported_inventory" else 0]["sha256"]
    return {"schema":"evercraft.food-transparency.fda-substances.v1","source_reported_count":total,"captured_count":len(rows),"coverage":status,
      "full_capture_blocker":failure,"sources":refs,"records":rows,"limits":["Inventory inclusion is not approval, current legal status, a toxicology verdict, or evidence of exposure.","References must be checked for specific food use, limits and current regulation.","Missing technical effects or regulations are not evidence of absence."],"publication":"held"}

def join(products,registry):
    by_name=defaultdict(list)
    for i,r in enumerate(registry): by_name[key(r["name"])].append(i)
    labels=defaultdict(set)
    for i,p in enumerate(products):
        seg,status=phrases(p.get("ingredients"))
        for s in seg: labels[key(s)].add(i)
    return [{"phrase":k,"product_indices":sorted(v),"registry_indices":by_name.get(k,[]),
      "status":"exact_name_candidate" if len(by_name.get(k,[]))==1 else "ambiguous_name" if by_name.get(k) else "unresolved"} for k,v in sorted(labels.items())]

SECTION=r"""<section id="substances"><h2>Inside the ingredient</h2><p id="substance-status"></p><p class="warn">An FDA inventory entry is not blanket approval or a safety rating. Label matches are text candidates, not proof of chemical identity, quantity, contamination or exposure.</p><label>Find a substance, identifier, technical effect or label phrase<br><input id="substance-query" placeholder="e.g. citric acid, emulsifier, sodium"></label><p><button id="registry-mode">FDA substance inventory</button> <button id="label-mode">Product label phrases</button></p><p id="substance-count"></p><div id="substance-results"></div><button id="substance-more">Show more</button><details><summary>Evidence lineage and acquisition limits</summary><pre id="substance-lineage"></pre></details></section>
<section id="measurements"><h2>What has actually been measured?</h2><p>FDA Total Diet Study laboratory evidence is a separate layer. Results for sampled food types must not be attached to an individual brand or lot without a documented match. The data have not yet been imported here.</p><a href="https://www.fda.gov/food/fda-total-diet-study-tds/fda-total-diet-study-tds-results">Official analytical results and downloads</a> · <a href="https://tdsi.fda.gov/">FDA Total Diet Study Interface</a></section>"""
JS=r"""<script>
(()=>{const D=JSON.parse(document.getElementById("data").textContent),R=D.substances,L=D.label_links,el=x=>document.getElementById(x);let mode="registry",limit=25;
function n(t,v){const x=document.createElement(t);x.textContent=v;return x}
function detail(r){const c=n("details","");c.append(n("summary",r.name+" · "+r.identifier),n("p","Technical effect: "+(r.technical_effect_as_reported||"Not listed")),n("p","FDA listed CFR references: "+(r.cfr_references_as_reported||"Not listed")),n("p",r.identifier_kind),n("pre","Source SHA256: "+r.source_sha256+"\nRow SHA256: "+r.source_row_sha256));return c}
el("substance-status").textContent=R.captured_count.toLocaleString()+" of "+R.source_reported_count.toLocaleString()+" reported registry rows · "+R.coverage.replaceAll("_"," ")+" · "+L.length+" distinct parsed label phrases.";
el("substance-lineage").textContent=JSON.stringify({sources:R.sources,limits:R.limits,blocker:R.full_capture_blocker},null,2);
function draw(){const q=el("substance-query").value.trim().toLowerCase(),items=mode==="registry"?R.records.filter(r=>[r.name,r.identifier,r.technical_effect_as_reported,r.cfr_references_as_reported].join(" ").toLowerCase().includes(q)):L.filter(r=>r.phrase.includes(q));el("substance-count").textContent=items.length.toLocaleString()+" matching "+(mode==="registry"?"inventory rows":"label phrases");const out=el("substance-results");out.replaceChildren();for(const r of items.slice(0,limit)){if(mode==="registry"){out.append(detail(r));continue}const d=n("details","");d.append(n("summary",r.phrase+" · "+r.product_indices.length+" product observations"),n("p",r.status.replaceAll("_"," ")+"; not a verified chemical match"));for(const i of r.product_indices){const p=D.products[i];d.append(n("p",(p.description||"Unknown product")+" — "+(p.brandName||p.brandOwner||"Unknown brand")),n("p",p.ingredients||"No declaration"))}for(const i of r.registry_indices)d.append(detail(R.records[i]));out.append(d)}el("substance-more").hidden=items.length<=limit}
el("registry-mode").onclick=()=>{mode="registry";limit=25;draw()};el("label-mode").onclick=()=>{mode="labels";limit=25;draw()};el("substance-query").oninput=()=>{limit=25;draw()};el("substance-more").onclick=()=>{limit+=25;draw()};draw();
})();</script>"""

def build(doc):
    html=render(doc).decode()
    require(html.count('<section id="research">')==1 and html.count("</html>")==1,"consumer template changed")
    return html.replace('<section id="research">',SECTION+'<section id="research">').replace("</nav>",'<a href="#substances">Ingredient intelligence</a><a href="#measurements">Lab measurements</a></nav>').replace("</html>",JS+"</html>").encode()

def self_test():
    raw=b"<p>Records Found: 2</p><table><tr><td>64-19-7</td><td>ACETIC ACID</td><td>PH CONTROL AGENT</td><td>184.1005</td></tr><tr><td>977164-02-5</td><td>OTHER</td><td></td><td></td></tr></table>"
    count,rows=parse(raw)
    require(count==len(rows)==2,"fixture count")
    links=join([{"ingredients":"Acetic acid, other ingredient"}],rows)
    require(links[0]["status"]=="exact_name_candidate" and links[1]["status"]=="unresolved","exact label matching")
    require(rows[1]["identifier_kind"]=="FDA assigned code","identifier distinction")
    print("FOOD_SUBSTANCE_ENGINE_SELF_TEST PASS")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--root",type=Path,default=ROOT)
    p.add_argument("--regional-sha")
    p.add_argument("--self-test",action="store_true")
    a=p.parse_args()
    if a.self_test:self_test();return
    doc=dataset(a.root)
    if a.regional_sha:
        require(bool(re.fullmatch(r"[a-f0-9]{64}",a.regional_sha)),"invalid atlas digest")
        require(sha((a.root/"lab"/a.regional_sha/"index.html").read_bytes())==a.regional_sha,"atlas hash mismatch")
        doc["regional_href"]="../../lab/"+a.regional_sha+"/index.html"
    registry=acquire(a.root/"substances")
    b=encoded(registry);rh=sha(b);write_once(a.root/"substances"/"receipts"/(rh+".json"),b)
    doc["substances"]=registry;doc["substance_receipt_sha256"]=rh
    doc["label_links"]=join(doc["products"],registry["records"])
    doc["lab_measurements_status"]="not_ingested"
    page=build(doc);h=sha(page);e=encoded(doc);out=a.root/"consumer"/h/"index.html"
    write_once(out,page);write_once(out.parent/"evidence.json",e)
    print(json.dumps({"status":"local_consumer_substances_built","path":str(out),"html_sha256":h,"evidence_sha256":sha(e),"substance_receipt_sha256":rh,
      "reported_substances":registry["source_reported_count"],"captured_substances":registry["captured_count"],"coverage":registry["coverage"],
      "label_phrases":len(doc["label_links"]),"exact_name_candidates":sum(r["status"]=="exact_name_candidate" for r in doc["label_links"]),
      "lab_measurements_status":"not_ingested","publication":"held"},indent=2))
if __name__=="__main__":main()
