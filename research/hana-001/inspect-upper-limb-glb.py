#!/usr/bin/env python3
"""HANA-009: quarantine inventory of local GLB/ZIP, no decoding, extraction or registration."""
import argparse, hashlib, io, json, math, re, struct, zipfile
from pathlib import Path

LIMIT=100_000_000
REPORTED_ZIP_SHA256="5af0190a6d7bf47393447ac30021e4f3ba619721c7f3a620c39a895947078432"
PATTERNS={
    "nerve":r"\b(nerve|plexus|nervus)\b",
    "artery":r"\b(artery|arteries|arteria|arteriae)\b",
    "vein":r"\b(vein|veins|vena|venae)\b",
    "lymphatic":r"\b(lymphatic|lymph node|lymph vessel)\b",
    "skin":r"\b(skin|integument|cutis)\b",
    "fascia":r"\b(fascia|retinaculum|aponeurosis)\b"
}

def digest(b): return hashlib.sha256(b).hexdigest()

def glb_inventory(b):
    if len(b)<20 or len(b)>LIMIT: raise ValueError("GLB size")
    magic,version,length=struct.unpack_from("<4sII",b)
    if magic!=b"glTF" or version!=2 or length!=len(b): raise ValueError("GLB header")
    n,t=struct.unpack_from("<I4s",b,12)
    if t!=b"JSON" or n%4 or n>20_000_000 or 20+n>len(b): raise ValueError("JSON chunk")
    d=json.loads(b[20:20+n].decode("utf-8"))
    if d.get("asset",{}).get("version")!="2.0": raise ValueError("asset version")
    offset=20+n
    chunk_types=[]
    while offset<len(b):
        if offset+8>len(b): raise ValueError("truncated chunk")
        count,kind=struct.unpack_from("<I4s",b,offset)
        offset+=8
        if count%4 or offset+count>len(b): raise ValueError("chunk bounds")
        chunk_types.append(kind.decode("ascii",errors="replace"))
        offset+=count
    nodes=d.get("nodes",[])
    meshes=d.get("meshes",[])
    accessors=d.get("accessors",[])
    if not all(isinstance(x,list) for x in (nodes,meshes,accessors)) or len(nodes)>100000 or len(meshes)>100000: raise ValueError("inventory limit")
    rows=[]
    for i,node in enumerate(nodes):
        if "mesh" not in node: continue
        m=node["mesh"]
        if type(m)!=int or not 0<=m<len(meshes): raise ValueError("mesh index")
        name=node.get("name","")
        if not isinstance(name,str): raise ValueError("node name")
        mesh=meshes[m]
        primitive_counts=[]
        for p in mesh.get("primitives",[]):
            pos=p.get("attributes",{}).get("POSITION")
            if type(pos)!=int or not 0<=pos<len(accessors): raise ValueError("position accessor")
            a=accessors[pos]
            count=a.get("count")
            if type(count)!=int or count<1: raise ValueError("accessor count")
            primitive_counts.append({"declared_position_count":count,"mode":p.get("mode",4),"draco": "KHR_draco_mesh_compression" in p.get("extensions",{})})
        rows.append({"node_index":i,"mesh_index":m,"node_name":name,"mesh_name":mesh.get("name",""),"candidate_layers":[k for k,v in PATTERNS.items() if re.search(v,name,re.I)],"primitives":primitive_counts})
    if not rows: raise ValueError("no mesh nodes")
    external_uris=[x["uri"] for group in ("buffers","images") for x in d.get(group,[]) if "uri" in x and not str(x["uri"]).startswith("data:")]
    return {"glb_sha256":digest(b),"glb_bytes":len(b),"node_count":len(nodes),"mesh_definition_count":len(meshes),"mesh_node_count":len(rows),"extensions_required":d.get("extensionsRequired",[]),"extensions_used":d.get("extensionsUsed",[]),"external_uri_count":len(external_uris),"chunk_types":chunk_types,"candidate_layer_counts":{k:sum(k in r["candidate_layers"] for r in rows) for k in PATTERNS},"rows":rows,"geometry_decoded":False,"coordinate_frame_verified":False,"anatomical_coverage_verified":False,"registration_authorized":False,"anatomical_scoring_authorized":False,"clinical_claims_authorized":False}

def inspect_local(data):
    if data[:4]==b"glTF": return {"input_kind":"glb",**glb_inventory(data)}
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        files=z.infolist()
        if len(files)>1000 or sum(f.file_size for f in files)>LIMIT: raise ValueError("ZIP limit")
        names=[f.filename for f in files]
        if len(names)!=len(set(names)): raise ValueError("duplicate ZIP members")
        glbs=[f for f in files if not f.is_dir() and f.filename.lower().endswith(".glb")]
        if len(glbs)!=1: raise ValueError("expected one GLB")
        raw=z.read(glbs[0])
        return {"input_kind":"zip","archive_sha256":digest(data),"archive_matches_third_party_reported_fingerprint":digest(data)==REPORTED_ZIP_SHA256,"archive_members":names,**glb_inventory(raw)}

def fixture(d):
    raw=json.dumps(d).encode()
    raw+=b" "*((-len(raw))%4)
    return struct.pack("<4sIII4s",b"glTF",2,20+len(raw),len(raw),b"JSON")+raw

def self_test():
    d={"asset":{"version":"2.0"},"nodes":[{"name":"Median nerve.r","mesh":0},{"name":"Radial artery.r","mesh":0}],"meshes":[{"primitives":[{"attributes":{"POSITION":0}}]}],"accessors":[{"count":3}]}
    b=fixture(d)
    r=inspect_local(b)
    assert r["mesh_node_count"]==2 and r["mesh_definition_count"]==1
    assert r["candidate_layer_counts"]["nerve"]==1
    assert r["candidate_layer_counts"]["artery"]==1
    assert not r["geometry_decoded"] and not r["registration_authorized"]
    buf=io.BytesIO()
    with zipfile.ZipFile(buf,"w") as z: z.writestr("upper-limb.glb",b)
    assert inspect_local(buf.getvalue())["glb_sha256"]==digest(b)
    for bad in (b[:-1],fixture({**d,"nodes":[{"mesh":99}]}),fixture({**d,"nodes":[]})):
        try: inspect_local(bad)
        except ValueError: continue
        raise AssertionError("invalid fixture accepted")
    print(json.dumps({"self_test":"passed","checks":8}))

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--input",type=Path)
    p.add_argument("--source-url")
    p.add_argument("--self-test",action="store_true")
    a=p.parse_args()
    if a.self_test: self_test(); return
    if a.input is None or not a.source_url or not a.source_url.startswith("https://"): p.error("local input and source URL required")
    with a.input.open("rb") as f: b=f.read(LIMIT+1)
    if len(b)>LIMIT: raise SystemExit("input size hold")
    print(json.dumps({"schema":"evercraft.hana.glb-quarantine-inventory.v1","source_url_owner_reported":a.source_url,"input_sha256":digest(b),"input_bytes":len(b),"license_review":"pending_asset_specific","redistribution_authorized":False,"note":"Names are candidates only. Geometry, provenance, transforms, physical coverage and clinical validity not established.",**inspect_local(b)},indent=2,allow_nan=False))
if __name__=="__main__": main()
