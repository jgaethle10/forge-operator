"""EPSCI-001 exploratory Hanford fault/gradient comparison.
Explicit offline execution; no scheduler, publication or production changes.
Fixed protocol from issue #2762; not confirmatory geological evidence.
"""
import argparse
import hashlib
import json
import math
import re
import statistics
from array import array
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

GRID_HASH = "7bc9c358efa60725bafa7a41ac292eb3054382d13b7df258ea35d2ab935a7253"
FAULT_HASH = "b7c87821d598ababbc54b8e81ff41a3fb8af6b8a80442e7b02f62185adf590b8"

def require(ok, reason):
    if not ok:
        raise ValueError(reason)

def verified(path, expected):
    raw = path.read_bytes()
    require(hashlib.sha256(raw).hexdigest() == expected, "input hash mismatch")
    return raw

def gradient(values, nx, ny, c, r, dx, dy, dummy):
    if not (1 <= c < nx-1 and 1 <= r < ny-1):
        return None
    i = r*nx+c
    v = [values[j] for j in (i,i-1,i+1,i-nx,i+nx)]
    if any(not math.isfinite(z) or z == dummy for z in v):
        return None
    return math.hypot((v[2]-v[1])/(2*dx),(v[4]-v[3])/(2*dy))

def sample_path(coords, interval=500):
    # Half-open segments; an exact shared-vertex sample occurs once.
    remaining = interval/2
    for (ax,ay),(bx,by) in zip(coords,coords[1:]):
        vx,vy = bx-ax,by-ay
        length = math.hypot(vx,vy)
        require(math.isfinite(length), "nonfinite projected segment")
        if not length:
            continue
        while remaining < length:
            yield ax+remaining*vx/length, ay+remaining*vy/length, -vy/length, vx/length
            remaining += interval
        remaining -= length

def classification(a):
    method = str(a.get("FAULT_DETECT_MET_DESC") or "").strip().lower()
    if method not in {"mapped trace","scarp in lidar"}:
        return None,"excluded_method"
    if a.get("FAULT_CONFIDENCE") not in {"Accurate fault trace","Approximate fault trace"}:
        return None,"excluded_confidence"
    if not str(a.get("TRACE_SOURCE_CITATION_CD") or "").strip():
        return None,"excluded_missing_citation"
    return method,None

def summarize(group):
    medians = [statistics.median(v) for v in group.values()]
    return {"paired_samples":sum(map(len,group.values())),
            "spatial_blocks":len(medians),
            "median_block_log_difference":statistics.median(medians),
            "positive_blocks":sum(v>0 for v in medians),
            "negative_blocks":sum(v<0 for v in medians),
            "zero_blocks":sum(v==0 for v in medians)}

def self_test():
    # Labeled synthetic fixtures only, no observations.
    v = array("d",[3*c+4*r for r in range(5) for c in range(5)])
    require(gradient(v,5,5,2,2,1,1,-1e32)==5,"gradient plane")
    require(gradient(v,5,5,0,2,1,1,-1e32) is None,"edge")
    v[11]=-1e32
    require(gradient(v,5,5,2,2,1,1,-1e32) is None,"missing neighbor")
    pts=list(sample_path([(0,0),(250,0),(250,0),(1000,0)]))
    require(pts==[(250,0,0,1),(750,0,0,1)],"shared vertex/spacing")
    require(classification({"FAULT_DETECT_MET_DESC":"Geophysical lineament"})[1]=="excluded_method","circular label")
    require(classification({"FAULT_DETECT_MET_DESC":"mapped trace","FAULT_CONFIDENCE":"Inferred fault trace"})[1]=="excluded_confidence","inferred label")
    require(classification({"FAULT_DETECT_MET_DESC":"Scarp in lidar","FAULT_CONFIDENCE":"Accurate fault trace"})[1]=="excluded_missing_citation","missing citation")
    require(summarize({(0,0):[1,2,3],(1,0):[-2]})["median_block_log_difference"]==0,"equal block weighting")
    print("SELF_TEST=PASS (8 synthetic checks)")

def run(grid, faults, output):
    import pyproj
    from pyproj import Transformer
    pyproj.network.set_network_enabled(False)
    raw=verified(grid,GRID_HASH)
    header,body=re.split(rb"(?m)^#GRID[ \t]*\r?\n",raw,maxsplit=1)
    header=header.decode("ascii")
    def field(name):
        m=re.search(r"(?m)^#"+name+r"[ \t]*\r?\n([^\r\n]+)",header)
        require(m is not None,"missing header "+name)
        return m.group(1).strip()
    require(field("SENSE")=="1" and float(field("ROTATION"))==0 and field("TRANSFORM").split()==["1","0"],"unsupported orientation or transform")
    require("NAD83 / UTM zone 10N" in header,"unexpected CRS")
    nx,ny=int(field("POINTS")),int(field("ROWS"))
    dx,dy=float(field("PTSEPARATION")),float(field("RWSEPARATION"))
    x0,y0=float(field("XORIGIN")),float(field("YORIGIN"))
    dummy=float(field("DUMMY"))
    require((nx,ny,dx,dy,x0,y0,dummy)==(1708,952,100,100,620200,5125800,-1e32),"unexpected grid geometry")
    values=array("d",map(float,body.split()))
    require(len(values)==nx*ny,"wrong grid length")
    require(all(math.isfinite(v) for v in values),"nonfinite raster value")
    present=[v for v in values if v!=dummy]
    require(len(present)==1123874,"valid mask differs from baseline")
    require(math.isclose(min(present),float(field("ZMINIMUM")),abs_tol=.01) and math.isclose(max(present),float(field("ZMAXIMUM")),abs_tol=.01),"header extrema mismatch")
    del present
    f=json.loads(verified(faults,FAULT_HASH))
    require(f["spatialReference"]["wkid"]==4326,"unexpected fault CRS")
    features=f["features"]
    require(len(features)==301 and len({a["attributes"]["OBJECTID"] for a in features})==301,"fault membership count")
    transformer=Transformer.from_crs("EPSG:4326","EPSG:26910",always_xy=True)
    def g(x,y):
        return gradient(values,nx,ny,round((x-x0)/dx),round((y-y0)/dy),dx,dy,dummy)
    blocks=defaultdict(lambda:defaultdict(list))
    stats=Counter()
    for feature in features:
        method,reason=classification(feature["attributes"])
        if reason:
            stats[reason]+=1
            continue
        stats["eligible_fault_records"]+=1
        accepted=0
        for path in feature["geometry"]["paths"]:
            coords=[transformer.transform(p[0],p[1],errcheck=True) for p in path]
            for x,y,nx_,ny_ in sample_path(coords):
                stats["candidate_samples"]+=1
                near,left,right=g(x,y),g(x+2000*nx_,y+2000*ny_),g(x-2000*nx_,y-2000*ny_)
                if None in (near,left,right):
                    continue
                block=(math.floor(x/10000),math.floor(y/10000))
                # log1p uses numerical gradient in fixed grid-unit/m scale.
                blocks[method][block].append(math.log1p(near)-math.log1p((left+right)/2))
                stats["valid_paired_samples"]+=1
                accepted+=1
        if accepted:
            stats["fault_records_with_valid_pairs"]+=1
    results={method:summarize(group) for method,group in blocks.items()}
    report={"experiment":"EPSCI-001-spatial-exploratory","timestamp":datetime.now(timezone.utc).isoformat(),
            "grid_sha256":GRID_HASH,"fault_sha256":FAULT_HASH,
            "script_sha256":hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
            "projection":{"source":"EPSG:4326","target":"EPSG:26910","pyproj":pyproj.__version__,"proj":pyproj.proj_version_str,"network_enabled":False},
            "sampling_interval_m":500,"control_offset_m":2000,"spatial_block_size_m":10000,
            "counts":dict(stats),"results":results,"confirmatory_validation":False,"earthquake_prediction":False,
            "systemia_admission_verified":False,
            "limitations":["Fault provenance not independently reviewed","Controls not lithology matched and may intersect other faults","Spatial blocks and overlapping features may remain dependent","Interpolated raster not independent measurements","No regional holdout or inferential p-value"]}
    with output.open("x") as h:
        json.dump(report,h,indent=2,allow_nan=False)
        h.write("\n")
    print(json.dumps(report,indent=2))
    print("SPATIAL_EXPERIMENT="+("PASS" if results else "HOLD_NO_VALID_PAIRS"))
    return 0 if results else 2

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--self-test",action="store_true")
    p.add_argument("--grid",type=Path)
    p.add_argument("--faults",type=Path)
    p.add_argument("--output",type=Path)
    a=p.parse_args()
    if a.self_test:
        self_test()
    else:
        require(all((a.grid,a.faults,a.output)),"explicit input/output paths required")
        raise SystemExit(run(a.grid,a.faults,a.output))
