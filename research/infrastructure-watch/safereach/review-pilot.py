#!/usr/bin/env python3
"""Offline SafeReach evidence replay and private geographic review sheet; no route advice."""
import argparse
import hashlib
import html
import json
import math
import os
from pathlib import Path
import runpy
from urllib.parse import parse_qs, urlsplit

C = runpy.run_path(str(Path(__file__).with_name("capture-pilot.py")))
LAYERS, BBOX, BASE, BATCH = (C[k] for k in ("LAYERS","BBOX","BASE","BATCH"))
def require(ok, message):
    if not ok:
        raise ValueError(message)

def audit(root):
    receipt = json.loads((root/"receipt.json").read_text())
    require(receipt.get("status")=="CAPTURED_REVIEW_REQUIRED" and receipt.get("bbox_wgs84")==BBOX
            and not receipt.get("error"),"CAPTURE_NOT_READY")
    files = {}
    for row in receipt["files"]:
        name = row["file"]
        require(Path(name).name==name and name not in files,"UNSAFE_OR_DUPLICATE_FILENAME")
        p = root/name
        require(p.is_file() and not p.is_symlink(),"MISSING_OR_LINKED_FILE")
        require(p.stat().st_size==row["bytes"] and p.stat().st_size<=C["MAX_BYTES"],"BYTE_MISMATCH")
        raw = p.read_bytes()
        require(hashlib.sha256(raw).hexdigest()==row["sha256"],"HASH_MISMATCH: "+name)
        data = json.loads(raw)
        require(isinstance(data,dict) and "error" not in data,"SOURCE_ERROR: "+name)
        files[name]=(row,data)
    used=set()
    def read(name,layer=None,query=None):
        row,data=files[name]
        used.add(name)
        url=urlsplit(row["url"])
        expected=BASE+("/"+str(layer) if layer is not None else "")+("/query" if query else "")
        actual=urlunsplit_base(url)
        require(actual==expected,"SOURCE_URL_MISMATCH: "+name)
        q=parse_qs(url.query)
        require(q=={k:[str(v)] for k,v in (query or {"f":"json"}).items()},"QUERY_MISMATCH: "+name)
        return data
    service=read("service.json")
    names={v["id"]:v["name"] for v in service["layers"]}
    counts={}; geometries={}; fields={}
    q={"f":"json","where":"1=1","geometry":BBOX,"geometryType":"esriGeometryEnvelope","inSR":4326,"spatialRel":"esriSpatialRelIntersects"}
    for layer,(name,geom) in LAYERS.items():
        require(names.get(layer)==name,"LAYER_IDENTITY")
        meta=read(f"{layer}-metadata.json",layer)
        require(meta.get("name")==name and meta.get("geometryType")==geom,"LAYER_SCHEMA")
        oid=meta["objectIdField"]
        count=read(f"{layer}-count.json",layer,{**q,"returnCountOnly":"true"})["count"]
        ids=C["reconcile_query_ids"](read(f"{layer}-ids.json",layer,{**q,"returnIdsOnly":"true"}),count,oid)
        rows=[]
        for offset in range(0,len(ids),BATCH):
            subset=ids[offset:offset+BATCH]
            batch=read(f"{layer}-features-{offset:04}.json",layer,{"f":"json","objectIds":",".join(map(str,subset)),
                        "outFields":"*","returnGeometry":"true","outSR":4326})
            C["validate_batch"](batch,oid,subset,geom)
            rows.extend(batch["features"])
        again=read(f"{layer}-count-recheck.json",layer,{**q,"returnCountOnly":"true"})["count"]
        repeated=C["reconcile_query_ids"](read(f"{layer}-ids-recheck.json",layer,{**q,"returnIdsOnly":"true"}),again,oid)
        require(again==count and repeated==ids,"RECHECK_MISMATCH")
        require(receipt["layers"][str(layer)]["count"]==count,"RECEIPT_COUNT_MISMATCH")
        counts[str(layer)]=count
        geometries[layer]=[r["geometry"] for r in rows]
        fields[str(layer)]=[{"name":f.get("name"),"alias":f.get("alias"),"type":f.get("type"),"units":f.get("units")} for f in meta.get("fields",[])]
    require(used==set(files) and set(receipt["layers"])==set(counts),"UNEXPECTED_MANIFEST_CONTENT")
    return receipt,counts,geometries,fields,len(files)

def urlunsplit_base(url):
    require(not url.fragment and not url.username and not url.password,"UNSAFE_URL")
    return url.scheme+"://"+url.netloc+url.path

def make_svg(geometries,counts):
    west,south,east,north=map(float,BBOX.split(","))
    w=600; h=round(w*(north-south)/((east-west)*math.cos(math.radians((south+north)/2))))
    def project(pair):
        require(isinstance(pair,(list,tuple)) and len(pair)>=2,"INVALID_VERTEX")
        x,y=pair[:2]
        require(all(type(v) in (int,float) and math.isfinite(v) for v in (x,y)) and -180<=x<=180 and -90<=y<=90,"INVALID_COORDINATE")
        return ((x-west)/(east-west)*w,(north-y)/(north-south)*h)
    def paths(g,kind):
        out=[]
        for part in g[kind]:
            require(isinstance(part,list) and len(part)>=(4 if kind=="rings" else 2),"INVALID_PART")
            pts=[project(p) for p in part]
            if kind=="rings": require(part[0][:2]==part[-1][:2],"UNCLOSED_RING")
            out.append("M"+" L".join(f"{x:.2f} {y:.2f}" for x,y in pts)+(" Z" if kind=="rings" else ""))
        return " ".join(out)
    items=[]
    for layer,kind,color in [(29,"rings","#7db3d1"),(35,"rings","#7a8090"),(20,"paths","#203f80")]:
        for g in geometries[layer]:
            d=paths(g,kind)
            style= 'fill="#7db3d1" fill-opacity="0.38" fill-rule="evenodd" stroke="#4b83a6" stroke-width="0.6"' if layer==29 else f'fill="none" stroke="{color}" stroke-width="{1.5 if layer==20 else 0.8}"'+(' stroke-dasharray="5 4"' if layer==35 else '')
            items.append(f'<path d="{d}" {style}/>')
    for layer,color,radius in [(26,"#8057a0",3.7),(34,"#a95a14",4.7),(23,"#555555",4.7)]:
        for g in geometries[layer]:
            x,y=project((g["x"],g["y"]))
            items.append(f'<circle cx="{x:.2f}" cy="{y:.2f}" r="{radius}" fill="{color}" stroke="white" stroke-width="0.9"/>')
    labels=[("Modeled inundation polygons",29,"#7db3d1"),("Route features (not validated routes)",20,"#203f80"),
            ("Mixed facility records (not confirmed refuge)",26,"#8057a0"),("Arrival-point records (not arrival surface)",34,"#a95a14"),
            ("Walk-time map coverage (not walk-time grid)",35,"#7a8090"),("Vertical evacuation records",23,"#555555")]
    legend=[]
    for i,(label,layer,color) in enumerate(labels):
        y=120+i*28
        legend.append(f'<rect x="650" y="{y-11}" width="12" height="12" fill="{color}"/><text x="670" y="{y}" font-size="13">{html.escape(label)}: {counts[str(layer)]}</text>')
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="{h+145}" viewBox="0 0 1100 {h+145}" font-family="sans-serif" fill="#172b36" role="img" aria-label="Private SafeReach research map, not for evacuation">
<rect width="1100" height="{h+145}" fill="#ffffff"/>
<text x="24" y="32" font-size="25" font-weight="bold">SafeReach | Ocean Shores source review</text>
<text x="24" y="55" font-size="14" fill="#a33d13">RESEARCH ONLY • NOT FOR EVACUATION • NO LIVE STATUS</text>
<defs><clipPath id="frame"><rect width="{w}" height="{h}"/></clipPath></defs>
<g transform="translate(24 80)"><rect width="{w}" height="{h}" fill="#f4f7f9" stroke="#86939c"/>
<g clip-path="url(#frame)">{''.join(items)}</g></g>
<text x="650" y="93" font-size="15" font-weight="bold">WGS source features intersecting envelope</text>
{''.join(legend)}
<text x="650" y="310" font-size="13">Zero matches do not prove no structures exist.</text>
<text x="650" y="334" font-size="13">No terrain, road network or basemap included.</text>
<text x="650" y="358" font-size="13">No travel time, safe destination or coverage conclusions.</text>
<text x="650" y="382" font-size="13">Compare against official maps and local records.</text>
<text x="24" y="{h+104}" font-size="12">Approximate equirectangular display; WGS84 envelope: {BBOX}. North up. Features clipped visually.</text>
<text x="24" y="{h+124}" font-size="12">Source: Washington Geological Survey Tsunami Hazard FeatureServer. Archived snapshot; not current conditions.</text>
</svg>'''

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--evidence",type=Path,required=True)
    p.add_argument("--out",type=Path,required=True)
    a=p.parse_args()
    receipt,counts,geometries,fields,n=audit(a.evidence)
    svg=make_svg(geometries,counts)
    a.out.mkdir(mode=0o700,exist_ok=False)
    (a.out/"private-source-review.svg").write_text(svg)
    result={"status":"OFFLINE_REPLAY_PASSED_REVIEW_REQUIRED","source_capture_finished":receipt["finished_utc"],
            "receipt_sha256":hashlib.sha256((a.evidence/"receipt.json").read_bytes()).hexdigest(),
            "raw_files_verified":n,"counts":counts,"fields":fields,
            "map_sha256":hashlib.sha256(svg.encode()).hexdigest(),
            "holds":["No independent official-map comparison yet.","No proof of absent refuge.",
                     "No route suitability, travel-time surface, capacity or gap inference.",
                     "No publication or operational use."]}
    (a.out/"review.json").write_text(json.dumps(result,indent=2)+"\n")
    print(json.dumps({k:v for k,v in result.items() if k!="fields"},indent=2))
    print("REVIEW_DIR="+str(a.out))
if __name__=="__main__":
    main()
