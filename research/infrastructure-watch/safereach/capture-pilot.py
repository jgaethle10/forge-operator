#!/usr/bin/env python3
"""Bounded official GIS capture, research only. Standard library, no routing."""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import time
from datetime import datetime, timezone
from urllib.parse import urlencode
from urllib.request import Request, build_opener, HTTPRedirectHandler

BASE = "https://gis.dnr.wa.gov/site3/rest/services/Geology/Tsunami_Hazard/FeatureServer"
# Approximate research envelope, NOT an evacuation boundary.
BBOX = "-124.22,46.88,-123.95,47.12"
LAYERS = {
    20: ("Evacuation Routes", "esriGeometryPolyline"),
    23: ("Vertical Evacuation Structures (VES)", "esriGeometryPoint"),
    26: ("Assembly Areas, Shelters, and Other Facilities", "esriGeometryPoint"),
    29: ("M9.0 Cascadia L1 Tsunami Inundation Extent", "esriGeometryPolygon"),
    34: ("M9.0 Cascadia L1 Tsunami Arrival Times", "esriGeometryPoint"),
    35: ("Walk Time Evacuation Maps", "esriGeometryPolygon"),
}
LIMIT = 4000
BATCH = 50
MAX_BYTES = 32 * 1024 * 1024

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

def validate_ids(value):
    if not isinstance(value, list) or any(type(i) is not int or i < 0 for i in value):
        raise ValueError("INVALID_OBJECT_IDS")
    if len(value) > LIMIT or len(set(value)) != len(value):
        raise ValueError("OBJECT_ID_CAP_OR_DUPLICATE")
    return sorted(value)

def reconcile_query_ids(data, count, oid):
    """Normalize explicit null only for independently confirmed zero-count queries."""
    if type(count) is not int or not 0 <= count <= LIMIT:
        raise ValueError("INVALID_OR_EXCESS_COUNT")
    if data.get("exceededTransferLimit") or data.get("objectIdFieldName") != oid:
        raise ValueError("ID_QUERY_SCHEMA_MISMATCH")
    if "objectIds" not in data:
        raise ValueError("MISSING_OBJECT_IDS")
    value = data["objectIds"]
    if value is None and count == 0:
        return []
    ids = validate_ids(value)
    if len(ids) != count:
        raise ValueError("COUNT_ID_MISMATCH")
    return ids

def validate_batch(data, oid, expected, geom):
    if data.get("exceededTransferLimit") or data.get("geometryType") != geom:
        raise ValueError("TRUNCATED_OR_GEOMETRY_TYPE_MISMATCH")
    sr = data.get("spatialReference", {})
    if sr.get("wkid") != 4326 and sr.get("latestWkid") != 4326:
        raise ValueError("OUTPUT_CRS_MISMATCH")
    rows = data.get("features")
    if not isinstance(rows, list):
        raise ValueError("MISSING_FEATURES")
    ids = validate_ids([r.get("attributes", {}).get(oid) for r in rows])
    if ids != sorted(expected):
        raise ValueError("FEATURE_ID_MISMATCH")
    key = {"esriGeometryPoint": "x", "esriGeometryPolyline": "paths",
           "esriGeometryPolygon": "rings"}[geom]
    for row in rows:
        g = row.get("geometry")
        if not isinstance(g, dict) or key not in g:
            raise ValueError("MISSING_GEOMETRY")
        if geom == "esriGeometryPoint":
            if not all(type(g.get(k)) in (int,float) and math.isfinite(g[k]) for k in ("x","y")):
                raise ValueError("INVALID_POINT")
        elif not isinstance(g[key], list) or not g[key]:
            raise ValueError("EMPTY_GEOMETRY")

def capture(out):
    out.mkdir(mode=0o700, parents=False, exist_ok=False)
    receipt = {"status":"HOLD", "scenario":"Cascadia L1 for layers 29 and 34 only",
               "bbox_wgs84":BBOX, "purpose":"research_only", "layers":{}, "files":[],
               "limitations":["Not live conditions, routes or capacity validation.",
                              "Envelope intersects features; it is not a community boundary.",
                              "Arrival points and map catalog are not matched travel-time surfaces.",
                              "Geometry schema checked, not spatial topology or engineering suitability."]}
    opener = build_opener(NoRedirect())
    def get(layer, action, params, label):
        url = BASE + ("/"+str(layer) if layer is not None else "") + action + "?" + urlencode(params)
        time.sleep(0.5)
        with opener.open(Request(url, headers={"User-Agent":"Evercraft-SafeReach-Research/0.1"}), timeout=45) as resp:
            raw = resp.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            raise ValueError("RESPONSE_BYTE_CAP")
        (out / label).write_bytes(raw)
        receipt["files"].append({"file":label,"url":url,"bytes":len(raw),
                                  "sha256":hashlib.sha256(raw).hexdigest(),
                                  "retrieved_utc":datetime.now(timezone.utc).isoformat()})
        data = json.loads(raw)
        if not isinstance(data, dict) or "error" in data:
            raise ValueError("SOURCE_ERROR")
        return data
    try:
        root = get(None,"",{"f":"json"},"service.json")
        reported = {r["id"]:r["name"] for r in root.get("layers",[])}
        for layer,(name,geom) in LAYERS.items():
            receipt["current_layer"] = {"id":layer,"name":name,"phase":"metadata"}
            if reported.get(layer) != name:
                raise ValueError("LAYER_IDENTITY_MISMATCH")
            meta = get(layer,"",{"f":"json"},f"{layer}-metadata.json")
            if meta.get("name") != name or meta.get("geometryType") != geom:
                raise ValueError("LAYER_SCHEMA_MISMATCH")
            oid = meta.get("objectIdField")
            if not oid:
                raise ValueError("NO_OBJECT_ID_FIELD")
            q = {"f":"json","where":"1=1","geometry":BBOX,"geometryType":"esriGeometryEnvelope",
                 "inSR":4326,"spatialRel":"esriSpatialRelIntersects"}
            receipt["current_layer"]["phase"] = "count_and_ids"
            count = get(layer,"/query",{**q,"returnCountOnly":"true"},f"{layer}-count.json").get("count")
            if type(count) is not int or not 0 <= count <= LIMIT:
                raise ValueError("INVALID_OR_EXCESS_COUNT")
            ids_data = get(layer,"/query",{**q,"returnIdsOnly":"true"},f"{layer}-ids.json")
            ids = reconcile_query_ids(ids_data,count,oid)
            receipt["current_layer"].update({"count":count,"ids_type":type(ids_data["objectIds"]).__name__,"phase":"features"})
            for offset in range(0,len(ids),BATCH):
                subset = ids[offset:offset+BATCH]
                data = get(layer,"/query",{"f":"json","objectIds":",".join(map(str,subset)),
                             "outFields":"*","returnGeometry":"true","outSR":4326},
                           f"{layer}-features-{offset:04}.json")
                validate_batch(data,oid,subset,geom)
            receipt["current_layer"]["phase"] = "recheck"
            repeated_count = get(layer,"/query",{**q,"returnCountOnly":"true"},f"{layer}-count-recheck.json").get("count")
            repeated = get(layer,"/query",{**q,"returnIdsOnly":"true"},f"{layer}-ids-recheck.json")
            repeated_ids = reconcile_query_ids(repeated,repeated_count,oid)
            if repeated_count != count or repeated_ids != ids:
                raise ValueError("SOURCE_CHANGED_DURING_CAPTURE")
            receipt["layers"][str(layer)] = {"name":name,"count":count,
                "status":"captured_schema_checked" if count else "zero_source_matches",
                "initial_ids_type":type(ids_data["objectIds"]).__name__,
                "recheck_ids_type":type(repeated["objectIds"]).__name__}
        receipt.pop("current_layer",None)
        receipt["status"] = "CAPTURED_REVIEW_REQUIRED"
    except Exception as exc:
        receipt["error"] = f"{type(exc).__name__}: {exc}"
    finally:
        receipt["finished_utc"] = datetime.now(timezone.utc).isoformat()
        (out/"receipt.json").write_text(json.dumps(receipt,indent=2)+"\n")
    print(json.dumps({"status":receipt["status"],"layers":receipt["layers"],
                      "receipt":str(out/"receipt.json"),"error":receipt.get("error"),
                      "current_layer":receipt.get("current_layer")},indent=2))
    return 0 if receipt["status"] == "CAPTURED_REVIEW_REQUIRED" else 1

def self_test():
    import unittest
    class Proof(unittest.TestCase):
        def test_ids(self):
            self.assertEqual(validate_ids([2,1]),[1,2])
            for bad in ([1,1],[True],["1"],None,list(range(LIMIT+1))):
                with self.assertRaises(ValueError): validate_ids(bad)
        def test_explicit_zero_ids(self):
            base={"objectIdFieldName":"OBJECTID"}
            for value in (None,[]):
                self.assertEqual(reconcile_query_ids({**base,"objectIds":value},0,"OBJECTID"),[])
            self.assertEqual(reconcile_query_ids({**base,"objectIds":[2,1]},2,"OBJECTID"),[1,2])
        def test_reject_ambiguous_or_inconsistent_ids(self):
            base={"objectIdFieldName":"OBJECTID"}
            for data,count in ((base,0),({**base,"objectIds":None},1),
                               ({**base,"objectIds":[]},1),({**base,"objectIds":[1]},0),
                               ({**base,"objectIds":None},False),
                               ({**base,"objectIds":None,"exceededTransferLimit":True},0),
                               ({"objectIdFieldName":"OTHER","objectIds":[]},0),
                               ({**base,"objectIds":[1,1]},2)):
                with self.assertRaises(ValueError):
                    reconcile_query_ids(data,count,"OBJECTID")
        def test_batch(self):
            row={"attributes":{"OBJECTID":1},"geometry":{"x":-124,"y":47}}
            good={"geometryType":"esriGeometryPoint","spatialReference":{"wkid":4326},"features":[row]}
            validate_batch(good,"OBJECTID",[1],"esriGeometryPoint")
            for bad in ({**good,"exceededTransferLimit":True},
                        {**good,"spatialReference":{"wkid":2927}},
                        {**good,"features":[]},
                        {**good,"features":[{"attributes":{"OBJECTID":1}}]}):
                with self.assertRaises(ValueError): validate_batch(bad,"OBJECTID",[1],"esriGeometryPoint")
    result=unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(Proof))
    return 0 if result.wasSuccessful() else 1

if __name__ == "__main__":
    os.umask(0o077)
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out",type=Path)
    parser.add_argument("--self-test",action="store_true")
    args=parser.parse_args()
    if args.self_test: raise SystemExit(self_test())
    if args.out is None: parser.error("--out is required")
    raise SystemExit(capture(args.out))
