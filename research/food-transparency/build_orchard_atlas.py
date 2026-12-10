#!/usr/bin/env python3
"""Bounded WSDA-derived orchard geography pilot, no ownership or production inference."""
import argparse
import datetime as dt
import json
import math
import os
from pathlib import Path
import urllib.request
from urllib.parse import urlencode
from collect_fda import encoded, sha, write_once
from collect_regional_census import ROOT

LAYER="https://services.arcgis.com/tsh3MgS57Cs86wmq/ArcGIS/rest/services/WSDA_Crop_2024_joinCropDetail_Yakima/FeatureServer/127"
OFFICIAL="https://agr.wa.gov/departments/land-and-water/natural-resources/agricultural-land-use"
WHERE="UPPER(County) = 'YAKIMA' AND UPPER(CropType) IN ('APPLE','APPLES')"
FIELDS="OBJECTID,County,CropType,CropGroup,Irrigation,ExactAcres,LastSurveyDate,DataSource"
LIMIT=150
MAX=12*1024*1024

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        raise ValueError("unexpected redirect")

def capture(root,name,url,params):
    u=url+"?"+urlencode(params)
    req=urllib.request.Request(u,headers={"User-Agent":"EvercraftFoodTransparency/0.17","Accept":"application/json"})
    with urllib.request.build_opener(NoRedirect()).open(req,timeout=45) as response:
        raw=response.read(MAX+1)
    if len(raw)>MAX:
        raise ValueError("response bound exceeded")
    h=sha(raw)
    write_once(root/"raw"/(h+".json"),raw)
    doc=json.loads(raw)
    if "error" in doc:
        raise ValueError("ArcGIS query refused; raw evidence preserved")
    return doc,{"kind":name,"url":u,"sha256":h}

def rings(geom):
    if not isinstance(geom,dict):
        raise ValueError("missing geometry")
    c=geom.get("coordinates")
    typ=geom.get("type")
    if typ=="Polygon":
        polys=[c]
    elif typ=="MultiPolygon":
        polys=c
    else:
        raise ValueError("unsupported geometry")
    if not isinstance(polys,list) or not polys:
        raise ValueError("empty geometry")
    n=0
    for poly in polys:
        if not isinstance(poly,list) or not poly:
            raise ValueError("empty polygon")
        for ring in poly:
            if not isinstance(ring,list) or len(ring)<4 or ring[0]!=ring[-1]:
                raise ValueError("invalid polygon ring")
            for point in ring:
                if not isinstance(point,list) or len(point)!=2 or any(type(v) not in (int,float) or not math.isfinite(v) for v in point):
                    raise ValueError("invalid position")
                x,y=point
                if not (-122<=x<=-118 and 45<=y<=48):
                    raise ValueError("position outside broad pilot envelope")
                n+=1
    if n>50000:
        raise ValueError("feature geometry exceeds bound")
    return polys

def normalize(meta,count,doc):
    fields={f["name"] for f in meta["fields"]}
    if meta["geometryType"]!="esriGeometryPolygon" or not set(FIELDS.split(",")).issubset(fields) or meta["objectIdField"]!="OBJECTID":
        raise ValueError("layer schema changed")
    if "Washington State Dept of Agriculture" not in meta.get("copyrightText",""):
        raise ValueError("source attribution changed")
    if type(count) is not int or count<0 or doc.get("type")!="FeatureCollection":
        raise ValueError("invalid count or feature collection")
    features=doc["features"]
    if len(features)!=min(count,LIMIT):
        raise ValueError("bounded query count mismatch")
    seen=set()
    out=[]
    for f in features:
        p=f["properties"]
        if str(p["County"]).upper()!="YAKIMA" or str(p["CropType"]).upper() not in ("APPLE","APPLES"):
            raise ValueError("feature outside requested scope")
        oid=p["OBJECTID"]
        if type(oid) is not int or oid in seen:
            raise ValueError("duplicate or invalid feature ID")
        seen.add(oid)
        a=p.get("ExactAcres")
        if a is not None and (type(a) not in (int,float) or not math.isfinite(a) or a<0):
            raise ValueError("invalid acreage")
        out.append({"object_id":oid,"crop":p["CropType"],"irrigation":p.get("Irrigation"),"source_acres":a,
            "last_survey_date_as_returned":p.get("LastSurveyDate"),"data_source":p.get("DataSource"),
            "polygons":rings(f["geometry"]),"source_feature_sha256":sha(encoded(f))})
    if [r["object_id"] for r in out]!=sorted(seen):
        raise ValueError("ordering mismatch")
    return out

HTML=r"""<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'">
<title>Evercraft | Agricultural Atlas pilot</title><style>
*{box-sizing:border-box}body{background:#0b1119;color:#e7edf0;font:16px/1.5 system-ui;margin:0}main{max-width:1100px;margin:auto;padding:24px}h1{font-size:clamp(28px,5vw,46px)}p{color:#b6c5ce}.panel{background:#151f2b;padding:18px;border:1px solid #30404c;border-radius:14px;margin:16px 0}svg{width:100%;height:auto;background:#101923;border-radius:10px;touch-action:auto}path{stroke:#0b1119;stroke-width:.6;cursor:pointer;fill:#a7e3b3}path:hover,path:focus{fill:#efc77e;outline:none}select,button{font:inherit;padding:8px;background:#23323e;color:white;border:1px solid #657784;border-radius:8px}pre{white-space:pre-wrap;overflow-wrap:anywhere}a{color:#a7e3b3}strong{color:#a7e3b3}
</style><main><h1>Agricultural Atlas</h1><p>Yakima County · apple polygons · 2024 named layer · mixed survey dates</p>
<div class="panel"><p id="count"></p><p>Bounded first-ID sample, not a representative or complete county inventory. Geometry only; no basemap, parcel ownership, water rights, production volume or farm-to-product connection inferred.</p><label>Irrigation <select id="filter"><option value="">All observations</option></select></label> <button id="reset">Reset view</button> <button id="zoom">Zoom in</button><svg id="map" viewBox="0 0 900 550" aria-label="Sampled apple polygons"></svg><pre id="details">Select a polygon to inspect its source attributes.</pre></div>
<div class="panel"><h2>Evidence and limits</h2><a href="https://agr.wa.gov/departments/land-and-water/natural-resources/agricultural-land-use">WSDA documentation</a><p>Published snapshots are not uniformly resurveyed annually. Source-reported acres are not independently measured here. Survey dates are shown as returned. ArcGIS hosted layer attributes WSDA; custody of the hosted copy has not been independently established.</p><button id="save">Export displayed features and lineage</button><pre id="receipt"></pre></div></main>
<script id="data" type="application/json">__DATA__</script><script>
const d=JSON.parse(document.getElementById("data").textContent),el=x=>document.getElementById(x),svg=el("map"),ns="http://www.w3.org/2000/svg";
const label=f=>f.irrigation===null||f.irrigation===undefined||f.irrigation===""?"Unknown":String(f.irrigation);
for(const v of [...new Set(d.features.map(label))].sort()){let o=document.createElement("option");o.value=v;o.textContent=v;el("filter").append(o)}
const active=()=>d.features.filter(f=>!el("filter").value||label(f)===el("filter").value);
function draw(){svg.replaceChildren();const rows=active(),pts=rows.flatMap(f=>f.polygons.flat(2));el("count").textContent=rows.length+" displayed of "+d.features.length+" captured; source query reported "+d.matching_features+" matches.";
if(!pts.length)return;let xmin=Infinity,xmax=-Infinity,ymin=Infinity,ymax=-Infinity;for(const [x,y] of pts){xmin=Math.min(xmin,x);xmax=Math.max(xmax,x);ymin=Math.min(ymin,y);ymax=Math.max(ymax,y)}
const c=Math.cos((ymin+ymax)*Math.PI/360),scale=Math.min(850/Math.max((xmax-xmin)*c,1e-8),500/Math.max(ymax-ymin,1e-8));
const px=x=>25+(x-xmin)*c*scale,py=y=>525-(y-ymin)*scale;
for(const f of rows){const path=document.createElementNS(ns,"path");path.setAttribute("fill-rule","evenodd");path.setAttribute("tabindex","0");path.setAttribute("aria-label","Feature "+f.object_id+" "+label(f));path.setAttribute("d",f.polygons.map(poly=>poly.map(r=>r.map(([x,y],i)=>(i?"L":"M")+px(x).toFixed(2)+" "+py(y).toFixed(2)).join(" ")+" Z").join(" ")).join(" "));const inspect=()=>{const {polygons,...attrs}=f;el("details").textContent=JSON.stringify(attrs,null,2)};path.addEventListener("click",inspect);path.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" ")inspect()});svg.append(path)}
svg.setAttribute("viewBox","0 0 900 550")}
el("filter").addEventListener("change",draw);el("reset").onclick=()=>svg.setAttribute("viewBox","0 0 900 550");el("zoom").onclick=()=>{let [x,y,w,h]=svg.getAttribute("viewBox").split(" ").map(Number);if(w>60)svg.setAttribute("viewBox",[x+w*.1,y+h*.1,w*.8,h*.8].join(" "))};
el("receipt").textContent=JSON.stringify(d.sources,null,2);
el("save").onclick=()=>{let u=URL.createObjectURL(new Blob([JSON.stringify({...d,features:active()},null,2)],{type:"application/json"})),a=document.createElement("a");a.href=u;a.download="evercraft-orchard-sample.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000)};draw();
</script></html>"""
def render(doc):
    return HTML.replace("__DATA__",json.dumps(doc,ensure_ascii=False).replace("<","\\u003c").replace(">","\\u003e").replace("&","\\u0026")).encode()

def self_test():
    m={"fields":[{"name":k} for k in FIELDS.split(",")],"geometryType":"esriGeometryPolygon","objectIdField":"OBJECTID","copyrightText":"Washington State Dept of Agriculture"}
    f={"properties":{"OBJECTID":1,"County":"Yakima","CropType":"Apple","ExactAcres":2,"Irrigation":"Drip"},"geometry":{"type":"Polygon","coordinates":[[[-120,46],[-120,46.1],[-119.9,46],[-120,46]]]}}
    d={"type":"FeatureCollection","features":[f]}
    assert len(normalize(m,1,d))==1
    for bad in ({"type":"FeatureCollection","features":[]},{"type":"FeatureCollection","features":[{**f,"properties":{**f["properties"],"County":"Other"}}]}):
        try:
            normalize(m,1,bad)
        except ValueError:
            pass
        else:
            raise AssertionError("invalid evidence accepted")
    assert b"\\u003c/script\\u003e" in render({"x":"</script>"})
    print("FOOD_ORCHARD_ATLAS_SELF_TEST PASS")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--root",type=Path,default=ROOT)
    p.add_argument("--self-test",action="store_true")
    a=p.parse_args()
    if a.self_test:
        self_test()
        return
    root=a.root/"regional"/"orchard-atlas"
    m,ms=capture(root,"metadata",LAYER,{"f":"json"})
    c,cs=capture(root,"count",LAYER+"/query",{"f":"json","where":WHERE,"returnCountOnly":"true"})
    g,gs=capture(root,"features",LAYER+"/query",{"f":"geojson","where":WHERE,"outFields":FIELDS,"returnGeometry":"true","outSR":4326,"orderByFields":"OBJECTID ASC","resultRecordCount":LIMIT})
    rows=normalize(m,c["count"],g)
    if not rows:
        raise ValueError("zero scoped matches: review crop labels before mapping")
    c2,c2s=capture(root,"count_recheck",LAYER+"/query",{"f":"json","where":WHERE,"returnCountOnly":"true"})
    if c2["count"]!=c["count"]:
        raise ValueError("count changed during capture")
    doc={"schema":"evercraft.food-transparency.orchard-atlas-pilot.v1","mission":"FOOD-TRANSPARENCY-001","retrieved_at_utc":dt.datetime.now(dt.timezone.utc).isoformat(),
        "source_attribution":m["copyrightText"],"official_program":OFFICIAL,"layer":LAYER,"layer_name":m["name"],"matching_features":c["count"],"sample_limit":LIMIT,
        "features":rows,"sources":[ms,cs,gs,c2s],"coverage":"ordered bounded sample, count rechecked but not a frozen source version",
        "publication":"held","runtime_dispatched":False}
    b=encoded(doc);h=sha(b);page=render(doc);ph=sha(page)
    out=root/"preview"/ph/"index.html"
    write_once(out,page);write_once(out.parent/"evidence.json",b)
    print(json.dumps({"status":"local_orchard_atlas_built","path":str(out),"html_sha256":ph,"evidence_sha256":h,"captured_features":len(rows),"matching_features":c["count"],"publication":"held"},indent=2))
if __name__=="__main__":
    main()
