#!/usr/bin/env python3
"""Sample an owner-reviewed local NOAA ETOPO 2022 global WGS84 GeoTIFF.
No download, installs, writes to production, or implied paleogeographic truth.
Requires existing rasterio. Output is a candidate requiring independent review.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import rasterio

def centers():
    for r in range(-12,12):
        for q in range(-31,32):
            lon=(q+r/2+0.5)*7.5
            lat=(r+0.5)*7.5
            if -180<=lon<180:
                yield q,r,lon,lat

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("raster",type=Path)
    p.add_argument("output",type=Path)
    p.add_argument("--expected-sha256",required=True)
    args=p.parse_args()
    if args.raster.is_symlink() or not args.raster.is_file():
        p.error("local regular raster required")
    if args.raster.resolve()==args.output.resolve():
        p.error("output must differ from source")
    h=hashlib.sha256()
    with args.raster.open("rb") as f:
        for chunk in iter(lambda:f.read(1024*1024),b""):
            h.update(chunk)
    if h.hexdigest()!=args.expected_sha256.lower():
        p.error("source digest mismatch")
    points=list(centers())
    with rasterio.open(args.raster) as ds:
        if ds.crs is None or ds.crs.to_epsg()!=4326 or ds.count!=1:
            p.error("single-band EPSG:4326 elevation raster required")
        if ds.bounds.left>-179 or ds.bounds.right<179 or ds.bounds.bottom>-89 or ds.bounds.top<89:
            p.error("global coverage required")
        if ds.transform.b!=0 or ds.transform.d!=0 or ds.transform.a<=0 or ds.transform.e>=0:
            p.error("north-up unrotated raster required")
        if not (0<ds.transform.a<=1/60+1e-8 and 0<-ds.transform.e<=1/60+1e-8):
            p.error("expected 60 arc-second or finer grid")
        if ds.scales[0]!=1 or ds.offsets[0]!=0:
            p.error("scaled elevation band unsupported")
        out=[]
        for (q,r,lon,lat),value in zip(points,ds.sample([(x,y) for _,_,x,y in points],masked=True),strict=True):
            if bool(value.mask[0]) if hasattr(value.mask,"__len__") else bool(value.mask):
                p.error("missing elevation sample")
            z=float(value[0])
            if not math.isfinite(z) or not -12000<=z<=10000:
                p.error("invalid elevation sample")
            out.append(dict(q=q,r=r,lon=lon,lat=lat,elevationM=round(z)))
    doc=dict(schema="evercraft.founders-arena.relief-samples.v1",evidence="candidate_etopo2022",
             source="NOAA ETOPO 2022",sourceUrl="https://www.ncei.noaa.gov/products/etopo-global-relief-model",
             sourceSha256=h.hexdigest(),crs="EPSG:4326",verticalUnits="m",reviewed=False,
             method="nearest native raster cell at game center; rounded meters",samples=out)
    with args.output.open("x",encoding="utf-8") as f:
        json.dump(doc,f,indent=2);f.write("\n")
    print(json.dumps({"samples":len(out),"sha256":h.hexdigest(),"status":"candidate_review_required"}))

if __name__=="__main__":
    main()
