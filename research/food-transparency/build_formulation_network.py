#!/usr/bin/env python3
"""Deterministic co-occurrence network of exact top-level label phrases."""
import argparse
from collections import Counter, defaultdict
from itertools import combinations
import json, os
from pathlib import Path
from collect_fda import sha, encoded, write_once
from collect_regional_census import ROOT
from build_grocery_phrase_front import load as replay_products, analyze, render as render_phrases, checked, require

HOME="64b3fbb5e737a662a944dbf9e040973392b1ede7d7b5581b6eae0549e5096014"
EVIDENCE="94717abf6bb40f2eaffc46998ad66129c6875cb464c2251cc625e0e02cf6e1c4"
RECEIPT="165a32f75b96ddbd9d3fc85f4a7eed49f3962b16276d94296c984b12ad14e211"

def network(index):
    by_product=defaultdict(set)
    held={x["product"] for x in index["held_labels"]}
    nodes=index["phrases"]
    require(len({r["phrase"] for r in nodes})==len(nodes),"duplicate phrase identity")
    for i,r in enumerate(nodes):
        hits=[h["product"] for h in r["hits"]]
        require(len(hits)==len(set(hits))==r["observations"],"duplicate or inconsistent phrase hit")
        for p in hits:
            require(type(p) is int and 0<=p<index["product_observations"] and p not in held,"invalid product link")
            by_product[p].add(i)
    require(sum(map(len,by_product.values()))==index["phrase_product_links"],"link reconciliation")
    pairs=Counter()
    for values in by_product.values():
        pairs.update(combinations(sorted(values),2))
    require(sum(pairs.values())==sum(len(v)*(len(v)-1)//2 for v in by_product.values()),"pair reconciliation")
    edges=[[a,b,n] for (a,b),n in sorted(pairs.items())]
    return {"schema":"evercraft.food-transparency.label-cooccurrence.v1",
      "phrase_receipt_sha256":RECEIPT,"nodes":len(nodes),"edges":edges,
      "distinct_pairs":len(edges),"pair_observations":sum(pairs.values()),
      "repeated_pairs":sum(n>=2 for n in pairs.values()),
      "parsed_labels":index["parsed_labels"],"held_labels":len(held),
      "limits":["Nodes are exact normalized top-level label phrases, not verified substances.",
      "An edge means two phrases appear on the same captured label observation. It does not establish chemical interaction, formulation quantity, or harm.",
      "Each pair counted at most once per observation. Held labels excluded; nested phrases not expanded.",
      "No inference to national prevalence or consumer exposure. Source keywords are selection mechanisms, not retail categories.",
      "Jaccard similarity is shared observations divided by the union of the two phrase hit sets, within the selected source scope."]}

def load(root):
    old=root/"consumer"/HOME
    html=checked(old/"index.html",HOME);doc=json.loads(checked(old/"evidence.json",EVIDENCE))
    tag=b'<script id="data" type="application/json">'
    require(html.count(tag)==1 and encoded(json.loads(html.split(tag,1)[1].split(b"</script>",1)[0]))==encoded(doc),"consumer evidence mismatch")
    saved=json.loads(checked(root/"grocery-phrases"/"receipts"/(RECEIPT+".json"),RECEIPT))
    require(doc["grocery_phrase_receipt_sha256"]==RECEIPT and saved==doc["grocery_phrase_index"],"phrase receipt mismatch")
    base=replay_products(root)
    require(encoded(base["products"])==encoded(doc["products"]),"product replay mismatch")
    require(encoded(analyze(base))==encoded(saved),"phrase replay mismatch")
    return doc

SECTION=r"""<section id="formulation-network"><h2>Explore formulation relationships</h2><p>Which exact ingredient-label phrases appear together? Select a phrase and optionally a source search, then inspect shared original labels.</p><div id="fn-stats" class="grid"></div><label>Find a phrase <input id="fn-search" placeholder="salt, citric acid, dextrose"></label><p><label>Selected phrase <select id="fn-focus" style="max-width:100%"></select></label> <label>Source keyword <select id="fn-scope"></select></label></p><p id="fn-coverage"></p><div class="scroll"><table><thead><tr><th>Related phrase</th><th>Shared labels</th><th>Jaccard similarity</th></tr></thead><tbody id="fn-rows"></tbody></table></div><p><button id="fn-prev">Previous relationships</button> <button id="fn-next">Next relationships</button></p><div class="card" id="fn-detail"></div><button id="fn-export">Export selected relationship evidence</button><details><summary>Research limits</summary><pre id="fn-method"></pre></details></section>"""
JS=r"""<script>(()=>{"use strict";const D=JSON.parse(document.getElementById("data").textContent),I=D.grocery_phrase_index,N=D.formulation_network,e=x=>document.getElementById(x),n=(t,v)=>{const z=document.createElement(t);z.textContent=v;return z},fmt=x=>x.toLocaleString("en-US");for(const [v,k] of [[N.nodes,"Phrase nodes"],[N.distinct_pairs,"Distinct co-occurring pairs"],[N.pair_observations,"Pair observations"],[N.repeated_pairs,"Pairs observed at least twice"]]){const c=n("div",""),b=n("div",fmt(v));c.className="card";b.className="big";c.append(b,n("p",k));e("fn-stats").append(c)}const all=n("option","All source searches");all.value="";e("fn-scope").append(all);for(const q of Object.keys(I.query_coverage)){const o=n("option",q);o.value=q;e("fn-scope").append(o)}
const nodes=I.phrases,adj=Array.from({length:nodes.length},()=>[]);for(const [a,b,c] of N.edges){adj[a].push([b,c]);adj[b].push([a,c])}let rows=[],page=0,chosen=null,dp=0,focus=-1;const scope=()=>e("fn-scope").value,ids=i=>new Set(nodes[i].hits.filter(h=>!scope()||h.query===scope()).map(h=>h.product));
function detail(){const out=e("fn-detail");out.replaceChildren();e("fn-export").disabled=!chosen;if(!chosen){out.append(n("p","Select a related phrase to inspect shared original labels."));return}out.append(n("h3",nodes[focus].phrase+" + "+nodes[chosen.i].phrase),n("p",fmt(chosen.shared.length)+" shared label observations in this scope."));for(const p of chosen.shared.slice(dp*15,dp*15+15)){const r=D.products[p],d=n("details","");d.append(n("summary",(r.description||"Unnamed")+" · FDC "+r.fdcId),n("p",r.ingredients||"Not provided"),n("pre",JSON.stringify({receipt_sha256:r.receipt_sha256,raw_sha256:r.raw_sha256,source_row_index:r.source_row_index,source_row_sha256:r.source_row_sha256},null,2)));const a=n("a","USDA source");a.href="https://fdc.nal.usda.gov/food-details/"+r.fdcId+"/nutrients";d.append(a);out.append(d)}const a=n("button","Previous labels"),b=n("button","Next labels");a.disabled=dp===0;b.disabled=(dp+1)*15>=chosen.shared.length;a.onclick=()=>{dp--;detail()};b.onclick=()=>{dp++;detail()};out.append(a," ",b)}
function draw(){const out=e("fn-rows");out.replaceChildren();for(const r of rows.slice(page*25,page*25+25)){const tr=n("tr",""),td=n("td",""),b=n("button",nodes[r.i].phrase);b.style.cssText="text-align:left;overflow-wrap:anywhere;max-width:100%";b.onclick=()=>{chosen=r;dp=0;detail()};td.append(b);tr.append(td,n("td",fmt(r.shared.length)),n("td",(100*r.j).toFixed(1)+"%"));out.append(tr)}e("fn-prev").disabled=page===0;e("fn-next").disabled=(page+1)*25>=rows.length}
function calculate(){focus=e("fn-focus").value===""?-1:Number(e("fn-focus").value);rows=[];page=0;chosen=null;if(focus<0){e("fn-coverage").textContent="No matching phrase.";draw();detail();return}const a=ids(focus);for(const [i,global] of adj[focus]){const b=ids(i),shared=[...a].filter(x=>b.has(x)).sort((x,y)=>x-y);if(!scope()&&shared.length!==global)throw Error("pair index mismatch");if(shared.length)rows.push({i,shared,j:shared.length/(a.size+b.size-shared.length),a:a.size,b:b.size})}rows.sort((a,b)=>b.shared.length-a.shared.length||nodes[a.i].phrase.localeCompare(nodes[b.i].phrase));e("fn-coverage").textContent=fmt(a.size)+" labels containing selected phrase · "+fmt(rows.length)+" related phrases in scope";draw();detail()}
function options(){const q=e("fn-search").value.trim().toLowerCase(),select=e("fn-focus"),old=select.value;select.replaceChildren();nodes.forEach((r,i)=>{if(r.phrase.includes(q)){const o=n("option",r.phrase);o.value=i;select.append(o)}});if([...select.options].some(o=>o.value===old))select.value=old;calculate()}e("fn-search").oninput=options;e("fn-focus").onchange=calculate;e("fn-scope").onchange=calculate;e("fn-prev").onclick=()=>{if(page){page--;draw()}};e("fn-next").onclick=()=>{if((page+1)*25<rows.length){page++;draw()}};e("fn-method").textContent=JSON.stringify({limits:N.limits,phrase_receipt_sha256:N.phrase_receipt_sha256},null,2);e("fn-export").onclick=()=>{if(!chosen)return;const obj={phrases:[nodes[focus].phrase,nodes[chosen.i].phrase],source_query:scope()||null,shared:chosen.shared.length,marginal_counts:[chosen.a,chosen.b],jaccard:chosen.j,products:chosen.shared.map(i=>D.products[i]),limits:N.limits,phrase_receipt_sha256:N.phrase_receipt_sha256},u=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:"application/json"})),a=n("a","");a.href=u;a.download="evercraft-label-relationship.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000)};options()})();</script>"""

def render(doc):
    h=render_phrases(doc).decode()
    tag='<section id="chemistry">'
    require(h.count(tag)==1 and h.count("</html>")==1,"template mismatch")
    return h.replace(tag,SECTION+tag).replace("</nav>",'<a href="#formulation-network">Formulation relationships</a></nav>').replace("</html>",JS+"</html>").encode()

def self_test():
    def node(name,products):
        return {"phrase":name,"observations":len(products),"hits":[{"product":p} for p in products]}
    idx={"phrases":[node("salt",[0,1]),node("sugar",[0,1]),node("water",[1])],"held_labels":[{"product":2}],"product_observations":3,"parsed_labels":2,"phrase_product_links":5}
    q=network(idx)
    require(q["edges"]==[[0,1,2],[0,2,1],[1,2,1]] and q["pair_observations"]==4 and q["repeated_pairs"]==1,"pair fixture")
    for invalid in ([0,0],[0,2]):
        bad={**idx,"phrases":[node("salt",invalid),*idx["phrases"][1:]]}
        try:network(bad)
        except ValueError:pass
        else:raise AssertionError("invalid edge source accepted")
    require(b'id="formulation-network"' in render({}),"missing view")
    print("FOOD_FORMULATION_NETWORK_SELF_TEST PASS")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--root",type=Path,default=ROOT);p.add_argument("--self-test",action="store_true");a=p.parse_args()
    if a.self_test:self_test();return
    doc=load(a.root);q=network(doc["grocery_phrase_index"])
    require((q["nodes"],q["distinct_pairs"],q["pair_observations"],q["repeated_pairs"])==(2717,37500,73531,9947),"pinned pair coverage mismatch")
    receipt=encoded(q);rh=sha(receipt);write_once(a.root/"formulation-network"/"receipts"/(rh+".json"),receipt)
    doc["formulation_network"]=q;doc["formulation_network_receipt_sha256"]=rh
    page=render(doc);h=sha(page);b=encoded(doc)
    require(len(page)<=96*1024*1024 and len(b)<=192*1024*1024,"output bound")
    out=a.root/"consumer"/h/"index.html";write_once(out,page);write_once(out.parent/"evidence.json",b)
    print(json.dumps({"status":"local_formulation_network_built","path":str(out),"html_sha256":h,"evidence_sha256":sha(b),"receipt_sha256":rh,"nodes":q["nodes"],"distinct_pairs":q["distinct_pairs"],"pair_observations":q["pair_observations"],"repeated_pairs":q["repeated_pairs"],"publication":"held","runtime_dispatched":False},indent=2))
if __name__=="__main__":main()
