#!/usr/bin/env python3
"""Private SafeReach official-map package. Downloads fixed agency publications and builds
one self-contained map-first HTML file. No route computation, no live status, no deployment."""
import argparse
import base64
from datetime import datetime, timezone
import hashlib
import html
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from urllib.request import Request, build_opener, HTTPRedirectHandler

SOURCES=[
 {"id":"cannon-beach","region":"Cannon Beach, OR","title":"Cannon Beach tsunami evacuation map","agency":"Oregon DOGAMI","edition":"Map revised June 15, 2022","url":"https://pubs.oregon.gov/dogami/tsubrochures/CannonBeach-EvacBrochure_onscreen.pdf","pages":2,"note":"Local and distant tsunami zones; official planning map, not site-specific analysis."},
 {"id":"north-ocean-shores","region":"Ocean Shores, WA","title":"North Ocean Shores tsunami evacuation walk times","agency":"Washington Geological Survey / WA EMD","edition":"October 2022","url":"https://mil.wa.gov/asset/6345cf9742f0f","pages":1,"note":"Modeled walk times; north peninsula coverage only, not a personalized route."},
 {"id":"ocean-city","region":"Ocean City / Copalis Beach, WA","title":"Ocean City to Copalis Beach tsunami evacuation walk times","agency":"Washington Geological Survey / WA EMD","edition":"September 2023","url":"https://fortress.wa.gov/dnr/geologydata/tsunami_walkmaps/ger_tsunami_walkmap_ocean_city_to_copalis_beach.pdf","pages":1,"note":"Modeled walk times; not real-time road conditions."}
]
CAP=64*1024*1024
class NoRedirect(HTTPRedirectHandler):
 def redirect_request(self,*args,**kwargs): return None

def digest(raw): return hashlib.sha256(raw).hexdigest()
def require(ok,msg):
 if not ok: raise ValueError(msg)
def fetch(s):
 with build_opener(NoRedirect()).open(Request(s["url"],headers={"User-Agent":"SafeReach-private-preparedness/1.0"}),timeout=60) as r:
  require(r.geturl()==s["url"],"UNEXPECTED_SOURCE_REDIRECT")
  raw=r.read(CAP+1)
 require(0<len(raw)<=CAP and raw.startswith(b"%PDF-"),"INVALID_OR_OVERSIZE_PDF")
 return raw

def render(pdf,s,work):
 info=subprocess.run(["pdfinfo",str(pdf)],capture_output=True,text=True,check=True,timeout=60).stdout
 m=re.search(r"^Pages:\s+(\d+)\s*$",info,re.M)
 require(m and int(m.group(1))==s["pages"],"SOURCE_PAGE_COUNT_CHANGED")
 prefix=work/s["id"]
 subprocess.run(["pdftoppm","-jpeg","-jpegopt","quality=92","-scale-to","4200",str(pdf),str(prefix)],
                check=True,timeout=120)
 images=sorted(work.glob(s["id"]+"-*.jpg"))
 require(len(images)==s["pages"],"PAGE_RENDER_COUNT")
 return [p.read_bytes() for p in images]

def build_page(records):
 payload=json.dumps(records,separators=(",",":"),ensure_ascii=True).replace("<","\\u003c")
 return TEMPLATE.replace("__DATA__",payload)

TEMPLATE="""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'">
<title>SafeReach | Coastal preparedness</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#101c25;color:#eef5f6;font:1.05rem/1.5 system-ui,sans-serif}main{max-width:54rem;margin:auto;padding:16px}h1{font-size:2.15rem;line-height:1.1;margin:8px 0}h2{font-size:1.3rem;margin:8px 0}p{margin:.5rem 0}.muted{color:#b9ccd2;font-size:.9rem}.warning{background:#362a20;border:1px solid #ce9a60;border-radius:12px;padding:14px;margin:16px 0}.card{background:#1a2b36;border:1px solid #38515f;border-radius:16px;padding:14px;margin:12px 0}button,select{font:inherit;color:inherit;min-height:54px;border:1px solid #55727f;border-radius:10px;padding:12px;background:#263e4a}button{cursor:pointer;font-weight:700}button.primary{background:#a9e3dc;color:#10232a;border-color:#a9e3dc;width:100%}button:focus-visible,select:focus-visible{outline:3px solid #ffca7b;outline-offset:2px}select{width:100%}.bar{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}.bar>*{flex:1}#scroll{overflow:auto;max-height:66vh;background:white;border-radius:8px;overscroll-behavior:contain}#sheet{position:relative;display:block;width:100%;line-height:0}#sheet img{display:block;width:100%;height:auto}#pin{position:absolute;width:22px;height:22px;border:3px solid white;box-shadow:0 0 0 2px #123349;border-radius:50%;background:#2469d1;transform:translate(-50%,-50%);pointer-events:none}#pin[hidden],section[hidden]{display:none}.pill{font-size:.85rem;color:#a9e3dc;font-weight:700}a{color:#a9e3dc}input{accent-color:#a9e3dc}
</style></head><body><main>
<p class="pill">SAFEREACH • PRIVATE PREPAREDNESS PREVIEW</p><h1>My way out</h1>
<p class="muted">Official maps stored inside this file. No service needed after saving it.</p>
<div class="warning"><strong>Do not wait for a phone or an app to evacuate.</strong><p>During strong or long coastal shaking, drop, cover and hold on. Once shaking stops, move inland or to high ground promptly, on foot if feasible. Follow local evacuation instructions and stay out of the hazard area until officials authorize return.</p></div>
<section class="card"><label for="region"><strong>Choose your area</strong></label><select id="region"></select><p class="muted" id="source"></p><button class="primary" id="show">Open official map</button></section>
<section id="mapCard" class="card" hidden>
<h2 id="title"></h2><p id="note" class="muted"></p>
<div class="bar"><button id="zoomIn" aria-label="Zoom in">Zoom +</button><button id="zoomOut" aria-label="Zoom out">Zoom −</button><button id="fit">Fit page</button></div>
<div id="scroll"><div id="sheet"><img id="map" alt="Full original agency map page. Zoom to read labels; original PDF is also available."><span id="pin" hidden></span></div></div>
<div class="bar"><button id="prev">Previous page</button><button id="next">Next page</button></div><p id="page" class="muted"></p>
<button id="mark">Mark my location on this page</button><p class="muted">Manual image mark only, not GPS. Tap the map after enabling marking. No route or safety calculation.</p>
<p id="status" role="status"></p><label><input type="checkbox" id="remember"> Keep my mark on this device</label>
<div class="bar"><button id="clear">Remove mark</button><button id="pdf">Save original PDF</button></div>
</section><section class="card"><h2>What this map can tell you</h2><p>These are archived agency planning publications, not current conditions or a guarantee of refuge. Check the original map coverage and edition, and practice a route approved by local emergency management. If you cannot identify a route, seek pre-event assistance planning. Do not infer that an ordinary building is a refuge.</p><p class="muted">No account, tracking, live warnings, network exchange or automatic navigation. Browser storage can be erased; keep the original PDF and a printed plan.</p></section></main>
<script type="application/json" id="data">__DATA__</script><script>
"use strict";
const $=id=>document.getElementById(id),records=JSON.parse($("data").textContent);
let idx=0,page=0,zoom=1,pin=null,armed=false,epoch=0;
const areaKey="safereach.official.area.v1";
try{const saved=localStorage.getItem(areaKey),i=records.findIndex(r=>r.sha256===saved);if(i>=0)idx=i;}catch(e){}
const key=()=> "safereach.official.pin.v1:"+records[idx].sha256;
const current=()=>records[idx];
for(let i=0;i<records.length;i++){const opt=document.createElement("option");opt.value=i;opt.textContent=records[i].region;$("region").append(opt)}
$("region").value=String(idx);
function showSource(){const r=current();$("source").textContent=r.agency+" • "+r.edition+" • retrieved "+r.retrieved.slice(0,10);$("title").textContent=r.title;$("note").textContent=r.note}
function setZoom(v){zoom=Math.min(5,Math.max(1,v));$("sheet").style.width=(zoom*100)+"%"}
function renderPin(){const visible=pin&&pin.page===page;$("pin").hidden=!visible;if(visible){$("pin").style.left=pin.x*100+"%";$("pin").style.top=pin.y*100+"%"}}
function valid(p){return p&&Number.isInteger(p.page)&&p.page>=0&&p.page<current().images.length&&Number.isFinite(p.x)&&p.x>=0&&p.x<=1&&Number.isFinite(p.y)&&p.y>=0&&p.y<=1&&Number.isFinite(Date.parse(p.at))}
function save(){if(!$("remember").checked||!pin)return;try{localStorage.setItem(key(),JSON.stringify(pin));localStorage.setItem(areaKey,current().sha256);$("status").textContent="Last manual mark saved locally • "+pin.at+" • not live GPS."}catch(e){$("status").textContent="Storage unavailable. Do not assume your mark is saved."}}
function restore(){pin=null;$("remember").checked=false;try{const v=JSON.parse(localStorage.getItem(key()));if(valid(v)){pin=v;page=v.page;$("remember").checked=true}}catch(e){}$("status").textContent=pin?"Last saved manual mark • "+pin.at+" • not live GPS.":"No marked location."}
function display(){const r=current();const ticket=++epoch;armed=false;$("map").src="data:image/jpeg;base64,"+r.images[page];$("page").textContent="Page "+(page+1)+" of "+r.images.length;$("prev").disabled=page===0;$("next").disabled=page+1===r.images.length;setZoom(1);$("scroll").scrollTo(0,0);renderPin();$("map").onerror=()=>{if(ticket===epoch)$("status").textContent="Map page unavailable. Use the original PDF."}}
$("region").onchange=()=>{idx=Number($("region").value);page=0;restore();showSource();if(!$("mapCard").hidden)display()};
$("show").onclick=()=>{$("mapCard").hidden=false;display();$("mapCard").scrollIntoView({block:"start"})};
$("zoomIn").onclick=()=>setZoom(zoom*1.5);$("zoomOut").onclick=()=>setZoom(zoom/1.5);$("fit").onclick=()=>{setZoom(1);$("scroll").scrollTo(0,0)};
$("prev").onclick=()=>{if(page>0){page--;display()}};$("next").onclick=()=>{if(page+1<current().images.length){page++;display()}};
$("mark").onclick=()=>{armed=true;$("status").textContent="Tap your approximate location on this map page."};
$("map").onclick=e=>{if(!armed)return;const r=e.currentTarget.getBoundingClientRect();const x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;if(x<0||x>1||y<0||y>1)return;pin={page,x,y,at:new Date().toISOString()};armed=false;renderPin();$("status").textContent="Manual mark • "+pin.at+" • not live GPS.";save()};
function removeStored(){try{localStorage.removeItem(key());if(localStorage.getItem(areaKey)===current().sha256)localStorage.removeItem(areaKey);return true}catch(e){return false}}
$("remember").onchange=()=>{if($("remember").checked)save();else if(!removeStored())$("status").textContent="Could not confirm deletion."};
$("clear").onclick=()=>{pin=null;armed=false;$("remember").checked=false;renderPin();$("status").textContent=removeStored()?"Mark removed.":"Visible mark removed; stored deletion unconfirmed."};
$("pdf").onclick=()=>{const raw=atob(current().pdf),bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);const u=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"})),a=document.createElement("a");a.href=u;a.download=current().id+".pdf";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000)};
showSource();restore();$("mapCard").hidden=false;display();
</script></body></html>"""

def main():
 os.umask(0o077)
 p=argparse.ArgumentParser(description=__doc__)
 p.add_argument("--out",type=Path,required=True)
 p.add_argument("--region",choices=[s["id"] for s in SOURCES],action="append",help="Select individual sources; default all")
 a=p.parse_args()
 require(shutil.which("pdfinfo") and shutil.which("pdftoppm"),"HOLD: existing Poppler pdfinfo/pdftoppm required")
 require(not a.out.exists(),"OUTPUT_EXISTS")
 a.out.mkdir(mode=0o700)
 report={"status":"HOLD","sources":[],"failures":[],"packages":[],"limits":["Private review, not public release.","Verify rendered map legibility and compare source editions; no site-specific route calculation.","Physical phone offline test pending."]}
 try:
  records=[]
  with tempfile.TemporaryDirectory(dir=a.out) as d:
   work=Path(d)
   for s in SOURCES:
    if a.region and s["id"] not in a.region: continue
    try:
     raw=fetch(s)
     pdf=a.out/(s["id"]+".pdf")
     pdf.write_bytes(raw)
     images=render(pdf,s,work)
     require(all(i.startswith(b"\xff\xd8\xff") for i in images),"INVALID_RENDER")
     row={**s,"retrieved":datetime.now(timezone.utc).isoformat(),"sha256":digest(raw)}
     record={**row,"pdf":base64.b64encode(raw).decode(),"images":[base64.b64encode(i).decode() for i in images]}
     page=build_page([record]).encode()
     require(len(page)<=100*1024*1024,"REGION_PACKAGE_SIZE_CAP")
     target=a.out/("SafeReach-"+s["id"]+".html")
     with target.open("xb") as f: f.write(page)
     report["packages"].append({"region":s["id"],"file":target.name,"sha256":digest(page),"bytes":len(page)})
     report["sources"].append({**row,"bytes":len(raw),"render_sha256":[digest(i) for i in images]})
     records.append(record)
    except Exception as e:
     report["failures"].append({"id":s["id"],"error":f"{type(e).__name__}: {e}"})
  if records:
   report["status"]="PARTIAL_PACKAGE_REVIEW_REQUIRED" if report["failures"] else "OFFICIAL_MAP_PACKAGE_BUILT_REVIEW_REQUIRED"
   page=build_page(records).encode()
   if len(records)>1 and len(page)<=180*1024*1024:
    target=a.out/"SafeReach-official-maps.html"
    with target.open("xb") as f: f.write(page)
    report["packages"].append({"region":"combined","file":target.name,"sha256":digest(page),"bytes":len(page)})
 except Exception as e:
  report["error"]=f"{type(e).__name__}: {e}"
 finally:
  (a.out/"receipt.json").write_text(json.dumps(report,indent=2)+"\n")
  print(json.dumps(report,indent=2))
 return 0 if report["status"].startswith("OFFICIAL_MAP_PACKAGE_BUILT") else 1
if __name__=="__main__":
 raise SystemExit(main())
