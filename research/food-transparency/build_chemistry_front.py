#!/usr/bin/env python3
"""Replay captured FDA chemistry and integrate food-type coverage into consumer home."""
import argparse
from collections import Counter, defaultdict
import json
import os
from pathlib import Path
import re
from collect_fda import sha, encoded, write_once
from collect_regional_census import ROOT
from build_consumer_front import dataset, render
from build_tds_elements import parse, summary, COLS, render as render_tds

TDS="86fdbcbaca12b5a25d3c868a350b7d6c1cc70c0bd1d24116b5b36a186cf120c4"
EVIDENCE="52763dfeca3f48c1e6f8895b3935c0630f4fdfd230659a4e1117a0e92b5983a5"
DATA="e358bdff4203eba66825edb8cc131669cdc3205cce752c2e898b5a2aa9e6c46c"
KEY="07f188430292d93f403d45a9c1698452fb782137119e240ae27d5cd2c174294b"
ATLAS="0f9166a4e63a0bfb0b789b8ca3ef7cfb3ae8cd19faffadae5276b4eb5e8eb785"
REPORT="https://www.fda.gov/media/159745/download"
SPECIATION={"Dimethylarsinic acid","Monomethylarsonic acid","Total inorganic arsenic"}

def require(ok,msg):
    if not ok: raise ValueError(msg)

def checked(path,digest):
    require(bool(re.fullmatch(r"[0-9a-f]{64}",digest)),"invalid digest")
    raw=path.read_bytes()
    require(sha(raw)==digest,"hash mismatch: "+str(path))
    return raw

def coverage(rows):
    foods=defaultdict(list)
    for r in rows: foods[(r[4],r[5])].append(r)
    return [{"food_id":k[0],"description":k[1],"analytical_records":len(v),
       "sample_key_count":len({tuple(x[1:9]) for x in v}),
       "analytes":sorted({x[9].strip() for x in v}),"fiscal_years":sorted({x[1] for x in v})}
       for k,v in sorted(foods.items(),key=lambda kv:(kv[0][1].casefold(),kv[0][0]))]

def verify_original_html(html, evidence):
    # Evidence JSON uses sorted keys; the original HTML uses insertion order.
    # Recover that original order from the hash-pinned HTML, then verify both
    # semantic payload equality and exact replay of the entire HTML template.
    start=b'<script id="payload" type="application/json">'
    end=b'</script>'
    require(html.count(start)==1,"missing or ambiguous HTML evidence payload")
    payload=html.split(start,1)[1].split(end,1)[0]
    embedded=json.loads(payload)
    require(encoded(embedded)==encoded(evidence),"HTML payload differs from evidence JSON")
    require(render_tds(embedded)==html,"original HTML template replay mismatch")

def verify(root):
    base=root/"tds-elements"
    html=checked(base/TDS/"index.html",TDS)
    d=json.loads(checked(base/TDS/"evidence.json",EVIDENCE))
    require(d["data_source"]["sha256"]==DATA and d["key_source"]["sha256"]==KEY,"source pin mismatch")
    raw=checked(base/"raw"/(DATA+".txt"),DATA)
    key=checked(base/"raw"/(KEY+".pdf"),KEY)
    require(key.startswith(b"%PDF-") and d["columns"]==COLS,"data dictionary mismatch")
    rows=parse(raw)
    require(rows==d["rows"] and summary(rows)==d["summary"],"source replay mismatch")
    verify_original_html(html,d)
    counts=Counter(x[9].strip() for x in rows)
    species=sum(counts[k] for k in SPECIATION)
    keys=len({tuple(x[1:9]) for x in rows})
    require(len(rows)==68993 and len(counts)==28 and species==162 and len(rows)-species==68831 and keys==3276 and len({x[4] for x in rows})==307,"FDA report reconciliation mismatch")
    return {"period":"FY2018–2020","observations":len(rows),"food_ids":307,"composite_sample_keys":keys,
      "element_results":len(rows)-species,"arsenic_speciation_results":species,"analytes":len(counts),
      "zero_tokens":sum(x[11].strip()=="0" for x in rows),"year_counts":d["summary"]["fiscal_year_counts"],
      "food_coverage":coverage(rows),"source_report":REPORT,"source_report_locator":"page 16, section 4",
      "source_data_sha256":DATA,"source_key_sha256":KEY,"evidence_sha256":EVIDENCE,"explorer_html_sha256":TDS,
      "href":"../../tds-elements/"+TDS+"/index.html",
      "limits":["Food types, not brands or lots. Sample keys reconstructed from source fields and reconcile to FDA composite sample total.",
      "Zero tokens are retained, not proof of absence. Reporting limits are not health thresholds.",
      "Counts are analytical records, not distinct foods or population exposure estimates. Arsenic forms are not additional elements."]}

SECTION=r"""<section id="chemistry"><h2>What has actually been measured?</h2><p>FDA Total Diet Study · fiscal years 2018–2020 · historical analytical evidence.</p><div class="grid" id="chemistry-stats"></div><p class="warn">These measurements describe sampled food types, not current brands, grocery products or your personal exposure. A reported zero does not establish absence.</p><p><a id="chemistry-open">Open the full chemistry laboratory</a> · <a id="chemistry-report" target="_blank" rel="noopener noreferrer">FDA study report</a></p><h3>Which foods have evidence?</h3><input id="chemistry-query" placeholder="Search food types or analytes (e.g. rice, lead)" aria-label="Search analytical coverage"><p id="chemistry-count"></p><div id="chemistry-foods"></div><button id="chemistry-more">Show more</button><details><summary>Source reconciliation</summary><pre id="chemistry-lineage"></pre></details></section>"""
JS=r"""<script>(()=>{const C=JSON.parse(document.getElementById("data").textContent).chemistry,el=x=>document.getElementById(x),fmt=x=>x.toLocaleString("en-US");function n(t,v,c){const x=document.createElement(t);x.textContent=v;if(c)x.className=c;return x}for(const [v,k] of [[C.observations,"Analytical results"],[C.food_ids,"Food identifiers"],[C.composite_sample_keys,"Composite sample keys"],[C.analytes,"Analyte names"]]){const c=n("div","","card");c.append(n("div",fmt(v),"big"),n("p",k));el("chemistry-stats").append(c)}el("chemistry-open").href=C.href;el("chemistry-report").href=C.source_report;let limit=12;function draw(){const q=el("chemistry-query").value.trim().toLowerCase(),rows=C.food_coverage.filter(x=>[x.description,x.food_id,...x.analytes].join(" ").toLowerCase().includes(q));el("chemistry-count").textContent=fmt(rows.length)+" food types with matching evidence";el("chemistry-foods").replaceChildren();for(const r of rows.slice(0,limit)){const d=n("details","");d.append(n("summary",r.description+" · "+fmt(r.analytical_records)+" results"),n("p","Food ID "+r.food_id+" · "+fmt(r.sample_key_count)+" composite sample keys · fiscal years "+r.fiscal_years.join(", ")),n("p",r.analytes.join(", ")));el("chemistry-foods").append(d)}el("chemistry-more").hidden=rows.length<=limit}el("chemistry-query").oninput=()=>{limit=12;draw()};el("chemistry-more").onclick=()=>{limit+=12;draw()};const {food_coverage,...lineage}=C;el("chemistry-lineage").textContent=JSON.stringify(lineage,null,2);draw()})();</script>"""

def build(doc):
    h=render(doc).decode()
    require(h.count('<section id="research">')==1 and h.count("</html>")==1,"base template mismatch")
    return h.replace("</nav>",'<a href="#chemistry">Lab measurements</a></nav>').replace('<section id="research">',SECTION+'<section id="research">').replace("</html>",JS+"</html>").encode()

def self_test():
    r=[1,"2018","2017","1","1","Milk","Winter","Regional","West","Lead ","ppb","0","1"]
    c=coverage([r,[2,*r[1:9],"Calcium ","ppm","1200","1"]])
    require(len(c)==1 and c[0]["analytical_records"]==2 and c[0]["sample_key_count"]==1 and c[0]["analytes"]==["Calcium","Lead"],"coverage fixture mismatch")
    require(b'id="chemistry"' in build({"chemistry":{}}),"missing chemistry view")
    original={"z":{"second":2,"first":1},"a":[{"y":3,"x":4}]}
    sorted_evidence=json.loads(encoded(original))
    original_html=render_tds(original)
    require(render_tds(sorted_evidence)!=original_html,"fixture must reproduce ordering mismatch")
    verify_original_html(original_html,sorted_evidence)
    for bad_html,bad_evidence in (
        (original_html,{"z":{"second":9,"first":1},"a":[{"y":3,"x":4}]}),
        (original_html.replace(b"<title>",b"<title>changed",1),sorted_evidence),
        (original_html.replace(b'<script id="payload"',b'<script id="missing"',1),sorted_evidence)):
        try:
            verify_original_html(bad_html,bad_evidence)
        except ValueError:
            pass
        else:
            raise AssertionError("altered HTML or evidence accepted")
    print("FOOD_CHEMISTRY_INTEGRATION_SELF_TEST PASS")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--root",type=Path,default=ROOT)
    p.add_argument("--self-test",action="store_true")
    a=p.parse_args()
    if a.self_test:self_test();return
    chemistry=verify(a.root)
    doc=dataset(a.root)
    checked(a.root/"lab"/ATLAS/"index.html",ATLAS)
    doc["regional_href"]="../../lab/"+ATLAS+"/index.html"
    doc["chemistry"]=chemistry
    doc["substance_inventory_status"]="V0.20 acquisition not independently admitted in this build"
    page=build(doc);h=sha(page);b=encoded(doc)
    out=a.root/"consumer"/h/"index.html"
    write_once(out,page);write_once(out.parent/"evidence.json",b)
    print(json.dumps({"status":"local_consumer_chemistry_integrated","path":str(out),"html_sha256":h,"evidence_sha256":sha(b),
        "analytical_records_replayed":chemistry["observations"],"food_coverage_rows":len(chemistry["food_coverage"]),
        "composite_sample_keys":chemistry["composite_sample_keys"],"element_results":chemistry["element_results"],
        "arsenic_speciation_results":chemistry["arsenic_speciation_results"],"publication":"held","runtime_dispatched":False},indent=2))
if __name__=="__main__":main()
