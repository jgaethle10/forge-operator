#!/usr/bin/env python3
"""County-wide land-use capture and offline visual lab; no external runtime."""
import argparse
from collections import Counter
import datetime as dt
import json
import math
import os
from pathlib import Path
import shutil
import sys
import urllib.request
import urllib.error
from urllib.parse import urlencode
from build_orchard_atlas import NoRedirect, MAX
from collect_fda import encoded, sha, write_once
from build_orchard_atlas import LAYER, FIELDS, capture, rings
from build_visual_lab import load as load_lab, render as render_lab
from collect_regional_census import ROOT

WHERE="UPPER(County) = 'YAKIMA'"
COUNTY="https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/5/query"
PLACES="https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Places_CouSub_ConCity_SubMCD/MapServer/4/query"
MAX_ROWS=30000
BATCH=250
MAX_RAW=200*1024*1024

def require(ok,msg):
    if not ok:
        raise ValueError(msg)

def ids(doc,count):
    a=doc.get("objectIds")
    require(doc.get("objectIdFieldName")=="OBJECTID" and isinstance(a,list),"invalid ID response")
    require(type(count) is int and 0<count<=MAX_ROWS and len(a)==count,"count/ID coverage mismatch or bound exceeded")
    require(all(type(x) is int and x>=0 for x in a) and len(set(a))==count,"invalid or duplicate ID")
    return sorted(a)

def normalize(doc,expected):
    require(doc.get("type")=="FeatureCollection" and isinstance(doc.get("features"),list),"invalid GeoJSON")
    out=[]
    for f in doc["features"]:
        p=f["properties"]
        require(str(p["County"]).upper()=="YAKIMA","county mismatch")
        oid=p["OBJECTID"]
        require(type(oid) is int,"invalid ID")
        acres=p.get("ExactAcres")
        require(acres is None or (type(acres) in (int,float) and math.isfinite(acres) and acres>=0),"invalid acreage")
        # Preserve exact source values; compact display geometry only.
        g=rings(f["geometry"])
        compact=[[[[round(x,6),round(y,6)] for x,y in ring] for ring in poly] for poly in g]
        out.append({"object_id":oid,"crop":p.get("CropType"),"crop_group":p.get("CropGroup"),
            "irrigation":p.get("Irrigation"),"source_acres":acres,"last_survey_date_as_returned":p.get("LastSurveyDate"),
            "data_source":p.get("DataSource"),"polygons":compact,"source_feature_sha256":sha(encoded(f))})
    require(sorted(r["object_id"] for r in out)==expected,"page ID mismatch")
    return sorted(out,key=lambda x:x["object_id"])

def context(root,grab):
    # Census boundary vintage is independent of the agricultural survey vintage.
    c=grab("county_boundary",COUNTY,{"f":"geojson","where":"GEOID='53077'","outFields":"GEOID,NAME","outSR":4326,"returnGeometry":"true","geometryPrecision":5})
    require(c.get("type")=="FeatureCollection" and len(c["features"])==1,"county boundary missing")
    f=c["features"][0]
    require(f["properties"]["GEOID"]=="53077","boundary scope mismatch")
    boundary=rings(f["geometry"])
    # Named nearby places are geographic context, not a claim all lie inside county.
    p=grab("nearby_incorporated_places",PLACES,{"f":"json","where":"STATE='53'","geometry":"-121.7,45.8,-119.7,47.3","geometryType":"esriGeometryEnvelope","inSR":4326,"spatialRel":"esriSpatialRelIntersects","outFields":"GEOID,BASENAME,INTPTLAT,INTPTLON","returnGeometry":"false","resultRecordCount":200})
    require(not p.get("exceededTransferLimit") and len(p["features"])<=200,"place coverage needs review")
    places=[]
    for row in p["features"]:
        a=row["attributes"]
        x,y=float(a["INTPTLON"]),float(a["INTPTLAT"])
        require(-122<=x<=-118 and 45<=y<=48 and str(a["GEOID"]).startswith("53"),"place outside pilot")
        places.append({"name":a["BASENAME"],"geoid":a["GEOID"],"lon":x,"lat":y})
    return {"county":{"name":f["properties"]["NAME"],"geoid":"53077","polygons":boundary},"places":places}

def page_request(root,name,url,params):
    # ArcGIS query supports form POST. Keep query parameters out of the URL.
    body=urlencode(params).encode("ascii")
    request=urllib.request.Request(url,data=body,method="POST",headers={
        "Content-Type":"application/x-www-form-urlencoded",
        "Accept":"application/json","User-Agent":"EvercraftFoodTransparency/0.18.2"})
    with urllib.request.build_opener(NoRedirect()).open(request,timeout=60) as response:
        raw=response.read(MAX+1)
    require(len(raw)<=MAX,"page response exceeds byte bound")
    digest=sha(raw)
    write_once(root/"raw"/(digest+".json"),raw)
    doc=json.loads(raw)
    require(isinstance(doc,dict) and "error" not in doc,"POST query refused; response preserved")
    return doc,{"kind":name,"method":"POST","url":url,"params":params,"sha256":digest}

def acquire(root, crop=None):
    root.mkdir(parents=True,exist_ok=True,mode=0o700)
    require(shutil.disk_usage(root).free>500*1024*1024,"insufficient disk for bounded capture")
    refs=[]
    total_bytes=0
    def account(ref):
        nonlocal total_bytes
        total_bytes+=(root/"raw"/(ref["sha256"]+".json")).stat().st_size
        require(total_bytes<=MAX_RAW,"aggregate capture limit exceeded")
        refs.append(ref)
    def grab(name,url,params):
        doc,ref=(page_request(root,name,url,params) if "objectIds" in params else capture(root,name,url,params))
        account(ref)
        return doc
    m=grab("layer_metadata",LAYER,{"f":"json"})
    require(m.get("geometryType")=="esriGeometryPolygon" and m.get("objectIdField")=="OBJECTID" and set(FIELDS.split(",")).issubset({f["name"] for f in m["fields"]}),"layer schema changed")
    require("Washington State Dept of Agriculture" in m.get("copyrightText",""),"source attribution changed")
    q=LAYER+"/query"
    county_count=grab("county_count",q,{"f":"json","where":WHERE,"returnCountOnly":"true"}).get("count")
    print("COUNTY_SOURCE_COUNT="+repr(county_count),file=sys.stderr,flush=True)
    require(type(county_count) is int and county_count>0,"county count invalid or zero; raw response preserved")
    inventory=None
    inventory_status="not_verified"
    try:
        inv=grab("county_crop_inventory",q,{"f":"json","where":WHERE,"returnGeometry":"false",
            "groupByFieldsForStatistics":"CropType","outStatistics":json.dumps([{"statisticType":"count","onStatisticField":"OBJECTID","outStatisticFieldName":"record_count"}])})
        candidate=[{"crop":f["attributes"]["CropType"],"records":f["attributes"]["record_count"]} for f in inv["features"]]
        require(not inv.get("exceededTransferLimit") and all(type(v["records"]) is int and v["records"]>0 for v in candidate),"inventory not complete")
        require(len({v["crop"] for v in candidate})==len(candidate) and sum(v["records"] for v in candidate)==county_count,"inventory count mismatch")
        inventory=candidate
        inventory_status="source_grouped_counts_reconciled"
    except Exception as e:
        inventory_status="held_"+type(e).__name__
        print("CROP_INVENTORY="+inventory_status,file=sys.stderr,flush=True)
    if crop is None and county_count>MAX_ROWS:
        crop="Apple"
    if crop is not None:
        require(isinstance(crop,str) and 0<len(crop)<=100 and all(ord(x)>=32 for x in crop),"invalid crop filter")
        where=WHERE+" AND UPPER(CropType) = '"+crop.upper().replace("'","''")+"'"
        if crop.casefold()=="apple":
            where=WHERE+" AND UPPER(CropType) IN ('APPLE','APPLES')"
        c=grab("scoped_count",q,{"f":"json","where":where,"returnCountOnly":"true"}).get("count")
    else:
        where=WHERE
        c=county_count
    print("GEOMETRY_SCOPE="+str(crop or "all")+" SOURCE_COUNT="+repr(c),file=sys.stderr,flush=True)
    require(type(c) is int and 0<c<=MAX_ROWS,"selected geometry scope outside capture bound; choose a narrower --crop")
    params={"f":"json","where":where,"returnIdsOnly":"true"}
    expected=ids(grab("county_ids",q,params),c)
    features=[]
    def get_page(batch,name):
        params={"f":"geojson","where":where,"objectIds":",".join(map(str,batch)),"outFields":FIELDS,"returnGeometry":"true","outSR":4326}
        try:
            doc=grab(name,q,params)
        except urllib.error.HTTPError as e:
            if e.code not in (400,404,405,413,414,415):
                raise
            # Only use short GET requests if the server rejects POST.
            if len(urlencode(params))>1300:
                require(len(batch)>1,"single-ID query too long")
                mid=len(batch)//2
                return get_page(batch[:mid],name+"_a")+get_page(batch[mid:],name+"_b")
            print("POST_HTTP_"+str(e.code)+" SHORT_GET_FALLBACK "+name,file=sys.stderr,flush=True)
            doc,ref=capture(root,name+"_get",q,params)
            account(ref)
        return normalize(doc,batch)
    for i in range(0,c,BATCH):
        batch=expected[i:i+BATCH]
        features.extend(get_page(batch,"page_"+str(i//BATCH)))
        print("GEOMETRY_PROGRESS="+str(len(features))+"/"+str(c),file=sys.stderr,flush=True)
    require([f["object_id"] for f in features]==expected,"full ID coverage mismatch")
    c2=grab("scoped_count_recheck",q,{"f":"json","where":where,"returnCountOnly":"true"})["count"]
    require(ids(grab("county_ids_recheck",q,params),c2)==expected,"source IDs changed during capture")
    if crop is not None:
        require(all(str(f["crop"]).casefold() in (("apple","apples") if crop.casefold()=="apple" else (crop.casefold(),)) for f in features),"crop scope mismatch")
    county_again=grab("county_total_recheck",q,{"f":"json","where":WHERE,"returnCountOnly":"true"}).get("count")
    require(county_again==county_count,"county total changed during capture")
    try:
        ctx=context(root,grab)
        context_status="captured"
    except Exception as e:
        ctx={"county":{"name":"Yakima County","geoid":"53077","polygons":[]},"places":[]}
        context_status="held_"+type(e).__name__
        print("CENSUS_CONTEXT="+context_status,file=sys.stderr,flush=True)
    return {"schema":"evercraft.food-transparency.county-atlas.v1","mission":"FOOD-TRANSPARENCY-001",
        "source_attribution":m["copyrightText"],"layer":LAYER,"layer_name":m["name"],"retrieved_at_utc":dt.datetime.now(dt.timezone.utc).isoformat(),
        "matching_features":c,"captured_features":len(features),"county_source_count":county_count,"geometry_crop_scope":crop,
        "county_crop_inventory":inventory,"inventory_status":inventory_status,"context_status":context_status,
        "features":features,"context":ctx,"sources":refs,
        "coverage":"All IDs returned by the selected geometry scope; county total separately counted. Grouped crop counts, when available, are inventory counts only. ID/count checked before and after; not a frozen source version or true inventory of all land.",
        "limitations":["Mixed observation years; not annual statistical census.","Hosted copy custody not independently established.",
          "Display polygons rounded to six decimal degrees; original response retained.",
          "Census geographic context has a separate vintage; no road, river or satellite layer yet.",
          "No parcel ownership, water rights, unique farm count, crop output or product sourcing inferred."],
        "publication":"held","runtime_dispatched":False}

ATLAS=r"""<section><h2>Agricultural Atlas · Yakima County</h2>
<p id="atlas-status"></p><p id="atlas-scope" class="note"></p><details><summary>County-wide source crop inventory (counts, not mapped coverage)</summary><pre id="county-inventory"></pre></details><p>Land-use classifications, not a list of farms. Mixed survey dates. Census geographic context is displayed only if successfully captured. No satellite, road or river layer yet.</p>
<div class="controls"><label>Crop / land use<select id="crop"></select></label><label>Irrigation<select id="irr"></select></label><label>Survey year<select id="survey"></select></label><button id="atlas-fit">Fit visible</button><button id="atlas-home">County overview</button><button id="atlas-plus">+</button><button id="atlas-minus">−</button><button id="atlas-export">Export filtered evidence</button></div>
<div class="grid" id="atlas-stats"></div>
<svg id="atlas-map" viewBox="0 0 1000 620" style="width:100%;height:auto;background:#0c1823;border-radius:10px;touch-action:none;cursor:grab" aria-label="Census county outline, nearby places and source-reported agricultural polygons"><g id="atlas-context"></g><g id="atlas-fields"></g><g id="atlas-labels"></g></svg>
<p class="note">Drag to pan · scroll to zoom · select a field. Map draws at most 5,000 filtered polygons; table and export retain all matching records. Acreage sums are source values, not overlap-corrected areas.</p>
<details open><summary>Selected observation</summary><pre id="atlas-detail">Select a field.</pre></details>
<details><summary>Crop inventory and irrigation counts</summary><div class="scroll"><table><thead><tr><th>Source crop / use</th><th>Records</th><th>Reported acres (known only)</th><th>Missing acreage</th></tr></thead><tbody id="atlas-counts"></tbody></table></div></details>
<details><summary>Map source receipts and caveats</summary><pre id="atlas-source"></pre></details>
</section>"""
JS=r"""<script>
(()=>{
"use strict";
const A=JSON.parse(document.getElementById("payload").textContent).atlas,el=x=>document.getElementById(x),svg=el("atlas-map"),ns="http://www.w3.org/2000/svg",fmt=x=>new Intl.NumberFormat("en-US",{maximumFractionDigits:2}).format(x),label=v=>v===null||v===undefined||v===""?"Unknown":String(v),yr=f=>f.last_survey_date_as_returned==null?"Unknown":String(new Date(f.last_survey_date_as_returned).getUTCFullYear());
const rows=A.features,colors=["#80d4a4","#d6b66e","#76b8df","#cfa5df","#e5a58a","#9bd7cc","#cbdc8e","#d0a4a0"],cropNames=[...new Set(rows.map(f=>label(f.crop)))].sort(),cropColors=new Map(cropNames.map((v,i)=>[v,colors[i%colors.length]]));
function opt(id,vals,all){const s=el(id),o=document.createElement("option");o.value="";o.textContent=all;s.append(o);for(const v of vals){const o=document.createElement("option");o.value=v;o.textContent=v;s.append(o)}}
opt("crop",cropNames,"All land-use types");opt("irr",[...new Set(rows.map(f=>label(f.irrigation)))].sort(),"All irrigation");opt("survey",[...new Set(rows.map(yr))].sort(),"All years");
if(cropNames.includes("Apple"))el("crop").value="Apple";
el("atlas-scope").textContent="County source total: "+fmt(A.county_source_count)+" · Geometry scope: "+(A.geometry_crop_scope||"all land-use types")+" · Census context: "+A.context_status;
el("county-inventory").textContent=A.county_crop_inventory?A.county_crop_inventory.slice().sort((a,b)=>b.records-a.records).map(v=>label(v.crop)+": "+fmt(v.records)).join("\n"):"Grouped inventory unavailable: "+A.inventory_status;
const bounds=fs=>{let a=Infinity,b=Infinity,c=-Infinity,d=-Infinity;for(const f of fs)for(const p of f.polygons)for(const r of p)for(const [x,y] of r){a=Math.min(a,x);b=Math.min(b,y);c=Math.max(c,x);d=Math.max(d,y)}return [a,b,c,d]};
const [a,b,c,d]=bounds([A.context.county,...rows]),cos=Math.cos((b+d)*Math.PI/360),s=Math.min(900/Math.max((c-a)*cos,1e-8),520/Math.max(d-b,1e-8)),X=x=>500+(x-(a+c)/2)*cos*s,Y=y=>310-(y-(b+d)/2)*s;
function n(tag,attrs){const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);return e}
function path(f){return f.polygons.map(p=>p.map(r=>r.map(([x,y],i)=>(i?"L":"M")+X(x).toFixed(3)+" "+Y(y).toFixed(3)).join(" ")+" Z").join(" ")).join(" ")}
if(A.context.county.polygons.length)el("atlas-context").append(n("path",{d:path(A.context.county),fill:"#1a2d38",stroke:"#a1bcc5","stroke-width":"1.2","vector-effect":"non-scaling-stroke","fill-rule":"evenodd"}));
for(const p of A.context.places){const x=X(p.lon),y=Y(p.lat),dot=n("circle",{cx:x,cy:y,r:2.3,fill:"#f1c780"}),t=n("text",{x:x+5,y:y-5,fill:"#e8d6a9","font-size":"10","pointer-events":"none"});t.textContent=p.name;el("atlas-labels").append(dot,t)}
let box=[0,0,1000,620];const set=v=>{box=v;svg.setAttribute("viewBox",v.join(" "))};
function filtered(){return rows.filter(f=>(!el("crop").value||label(f.crop)===el("crop").value)&&(!el("irr").value||label(f.irrigation)===el("irr").value)&&(!el("survey").value||yr(f)===el("survey").value))}
function make(t,v){const x=document.createElement(t);x.textContent=v;return x}
function draw(){const fs=filtered(),g=el("atlas-fields");g.replaceChildren();el("atlas-detail").textContent="Select a field.";
const shown=fs.slice(0,5000);for(const f of shown){const e=n("path",{d:path(f),fill:cropColors.get(label(f.crop)),stroke:"#14232d","stroke-width":".4","vector-effect":"non-scaling-stroke","fill-rule":"evenodd",tabindex:0,"aria-label":label(f.crop)+" field "+f.object_id});e.style.cursor="pointer";const pick=()=>{const {polygons,...attrs}=f;el("atlas-detail").textContent=JSON.stringify(attrs,null,2)};e.onclick=pick;e.onkeydown=k=>{if(k.key==="Enter"||k.key===" "){k.preventDefault();pick()}};g.append(e)}
el("atlas-status").textContent=fmt(A.captured_features)+" source IDs captured of "+fmt(A.matching_features)+" reported matches · "+fmt(fs.length)+" filtered · "+fmt(shown.length)+" drawn · "+cropNames.length+" source crop/use labels.";
const groups=new Map();let acres=0,missing=0;for(const f of fs){const k=label(f.crop),v=groups.get(k)||[0,0,0];v[0]++;if(f.source_acres==null){missing++;v[2]++}else{acres+=f.source_acres;v[1]+=f.source_acres}groups.set(k,v)}
const st=el("atlas-stats");st.replaceChildren();for(const [v,k] of [[fmt(fs.length),"Filtered records"],[fmt(acres),"Known reported acres"],[fmt(missing),"Missing acreage"],[fmt(groups.size),"Crop/use labels"]]){const card=make("div","");card.className="card";const h=make("div",v);h.className="big";card.append(h,make("p",k));st.append(card)}
const tb=el("atlas-counts");tb.replaceChildren();for(const [k,v]of [...groups].sort((a,b)=>b[1][0]-a[1][0])){const tr=make("tr","");for(const x of [k,...v.map(fmt)])tr.append(make("td",x));tb.append(tr)}}
function fit(){const f=filtered();if(!f.length)return;const [x,y,u,v]=bounds(f),w=Math.max(20,(X(u)-X(x))*1.15,(Y(y)-Y(v))*1000/620*1.15),h=w*620/1000;set([(X(x)+X(u)-w)/2,(Y(y)+Y(v)-h)/2,w,h])}
function zoom(k,rx=.5,ry=.5){const [x,y,w,h]=box;if(w*k<10||w*k>5000)return;set([x+w*rx*(1-k),y+h*ry*(1-k),w*k,h*k])}
el("atlas-fit").onclick=fit;el("atlas-home").onclick=()=>set([0,0,1000,620]);el("atlas-plus").onclick=()=>zoom(.75);el("atlas-minus").onclick=()=>zoom(1/.75);svg.addEventListener("wheel",e=>{e.preventDefault();const r=svg.getBoundingClientRect();zoom(e.deltaY>0?1.2:.83,(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height)},{passive:false});
let drag=null;svg.addEventListener("pointerdown",e=>{if(e.button===0)drag={x:e.clientX,y:e.clientY,id:e.pointerId,box:[...box],moved:false}});svg.addEventListener("pointermove",e=>{if(!drag||drag.id!==e.pointerId)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(!drag.moved&&Math.hypot(dx,dy)<5)return;if(!drag.moved){drag.moved=true;svg.setPointerCapture(e.pointerId)}const r=svg.getBoundingClientRect();set([drag.box[0]-dx*drag.box[2]/r.width,drag.box[1]-dy*drag.box[3]/r.height,drag.box[2],drag.box[3]])});for(const k of ["pointerup","pointercancel","lostpointercapture"])svg.addEventListener(k,()=>drag=null);
for(const k of ["crop","irr","survey"])el(k).onchange=draw;
el("atlas-source").textContent=JSON.stringify({sources:A.sources,coverage:A.coverage,limitations:A.limitations},null,2);
el("atlas-export").onclick=()=>{const f=filtered(),blob=new Blob([JSON.stringify({...A,features:f,export_scope:{crop:el("crop").value,irrigation:el("irr").value,year:el("survey").value,exported_features:f.length}},null,2)],{type:"application/json"}),u=URL.createObjectURL(blob),a=document.createElement("a");a.href=u;a.download="evercraft-yakima-landuse-filtered.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000)};draw();
})();
</script>"""

def render(lab,atlas):
    lab={**lab,"atlas":atlas,"gaps":[g for g in lab["gaps"] if not g.startswith("Geospatial")]+["Scoped land-use geometry captured; see map coverage and county inventory. Additional water, road, terrain, facility and independent source custody evidence pending."]}
    html=render_lab(lab).decode()
    require(html.count("<footer>")==1 and html.count("</body></html>")==1,"base template changed")
    return html.replace("<footer>",ATLAS+"<footer>").replace("</body></html>",JS+"</body></html>").encode(),lab

def self_test():
    f={"properties":{"OBJECTID":8,"County":"Yakima","CropType":"Pear","CropGroup":"Orchard","ExactAcres":None},"geometry":{"type":"Polygon","coordinates":[[[-120,46],[-120,46.1],[-119.9,46],[-120,46]]]}}
    doc={"type":"FeatureCollection","features":[f]}
    require(ids({"objectIdFieldName":"OBJECTID","objectIds":[8,1]},2)==[1,8],"ID ordering")
    require(normalize(doc,[8])[0]["source_acres"] is None,"missing acreage imputed")
    for bad in ([7],[8,8],[]):
        try:
            normalize(doc,bad)
        except ValueError:
            pass
        else:
            raise AssertionError("page mismatch accepted")
    from unittest.mock import patch, MagicMock
    import tempfile
    with tempfile.TemporaryDirectory() as directory:
        raw=encoded(doc)
        response=MagicMock()
        response.__enter__.return_value.read.return_value=raw
        opener=MagicMock()
        opener.open.return_value=response
        with patch("urllib.request.build_opener",return_value=opener):
            result,ref=page_request(Path(directory),"fixture","https://example.invalid/query",{"objectIds":"8,9","f":"geojson"})
        request=opener.open.call_args.args[0]
        require(request.get_method()=="POST" and request.full_url=="https://example.invalid/query","query transport regression")
        require(request.data==b"objectIds=8%2C9&f=geojson" and ref["params"]["objectIds"]=="8,9","POST lineage regression")
        require(result==doc and (Path(directory)/"raw"/(ref["sha256"]+".json")).read_bytes()==raw,"POST preservation regression")
    print("FOOD_COUNTY_ATLAS_SELF_TEST PASS")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test",action="store_true")
    p.add_argument("--root",type=Path,default=ROOT)
    p.add_argument("--crop",help="Explicit source crop label; defaults to all if within bound, otherwise Apple")
    a=p.parse_args()
    if a.self_test:
        self_test()
        return
    lab=load_lab(a.root)
    atlas=acquire(a.root/"regional"/"county-atlas",a.crop)
    page,combined=render(lab,atlas)
    h=sha(page);b=encoded(combined);eh=sha(b)
    require(len(page)<100*1024*1024 and len(b)<250*1024*1024,"output exceeds bound")
    out=a.root/"lab"/h/"index.html"
    write_once(out,page);write_once(out.parent/"evidence.json",b)
    print(json.dumps({"status":"local_county_atlas_lab_built","path":str(out),"html_sha256":h,"evidence_sha256":eh,
        "captured_features":atlas["captured_features"],"matching_features":atlas["matching_features"],
        "county_source_count":atlas["county_source_count"],"geometry_crop_scope":atlas["geometry_crop_scope"],"inventory_status":atlas["inventory_status"],
        "context_status":atlas["context_status"],"county_crop_inventory":atlas["county_crop_inventory"],
        "crop_label_counts":dict(Counter(str(f["crop"]) for f in atlas["features"])),
        "context_places":len(atlas["context"]["places"]),"source_receipts":len(atlas["sources"]),
        "publication":"held","runtime_dispatched":False},indent=2))
if __name__=="__main__":
    main()
