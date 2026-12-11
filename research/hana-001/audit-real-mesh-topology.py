#!/usr/bin/env python3
"""HANA-008: read-only topology audit, in unverified source coordinates."""
import argparse
import collections
import hashlib
import io
import json
import math
from pathlib import Path
import zipfile

PIN = "9e88aaf7a87722019f8f947ccfc3fdf84d259715936d00ddd2ba2f713c436ee3"

def parse_obj(raw):
    vertices, faces = [], []
    for line in raw.decode("utf-8-sig").splitlines():
        fields = line.split("#", 1)[0].split()
        if not fields:
            continue
        if fields[0] == "v":
            if len(fields) != 4:
                raise ValueError("unsupported vertex encoding")
            xyz = tuple(map(float, fields[1:]))
            if not all(map(math.isfinite, xyz)):
                raise ValueError("nonfinite vertex")
            vertices.append(xyz)
        elif fields[0] == "f":
            if len(fields) != 4:
                raise ValueError("non-triangular face")
            face = []
            for token in fields[1:]:
                i = int(token.split("/")[0])
                if i == 0:
                    raise ValueError("invalid OBJ index")
                face.append(i-1 if i > 0 else len(vertices)+i)
                if i < 0 and face[-1] < 0:
                    raise ValueError("invalid relative index")
            faces.append(tuple(face))
    if not vertices or not faces or any(i < 0 or i >= len(vertices) for f in faces for i in f):
        raise ValueError("missing mesh or out-of-range index")
    return vertices, faces

def topology(vertices, faces):
    edges = collections.Counter()
    face_keys = collections.Counter()
    degenerate = zero_area = 0
    used = set()
    adjacency = collections.defaultdict(set)
    for a,b,c in faces:
        used.update((a,b,c))
        face_keys[tuple(sorted((a,b,c)))] += 1
        if len({a,b,c}) < 3:
            degenerate += 1
            continue
        u = tuple(vertices[b][i]-vertices[a][i] for i in range(3))
        v = tuple(vertices[c][i]-vertices[a][i] for i in range(3))
        cross = (u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0])
        if math.hypot(*cross) == 0:
            zero_area += 1
            continue
        for x,y in ((a,b),(b,c),(c,a)):
            edges[tuple(sorted((x,y)))] += 1
            adjacency[x].add(y)
            adjacency[y].add(x)
    unseen = set(adjacency)
    components = []
    while unseen:
        q = [unseen.pop()]
        for x in q:
            for y in adjacency[x]:
                if y in unseen:
                    unseen.remove(y)
                    q.append(y)
        components.append(len(q))
    return {
        "vertices":len(vertices),"faces":len(faces),
        "unused_vertices":len(vertices)-len(used),
        "degenerate_index_faces":degenerate,
        "zero_area_distinct_index_faces":zero_area,
        "duplicate_face_records":sum(n-1 for n in face_keys.values()),
        "boundary_edges":sum(n==1 for n in edges.values()),
        "nonmanifold_edges":sum(n>2 for n in edges.values()),
        "edge_connected_vertex_components":len(components),
        "largest_component_vertices":max(components,default=0)
    }

def inspect_mesh(raw):
    v,f = parse_obj(raw)
    lookup = {}
    unique = []
    remap = []
    for p in v:
        if p not in lookup:
            lookup[p] = len(unique)
            unique.append(p)
        remap.append(lookup[p])
    mapped = [tuple(remap[i] for i in face) for face in f]
    return {"original_index_topology":topology(v,f),
            "exact_coordinate_equivalence_topology":topology(unique,mapped),
            "repeated_coordinate_records":len(v)-len(unique)}

def self_test():
    raw = b"v 0 0 0\nv 1 0 0\nv 0 1 0\nv 0 0 0\nf 1 2 3\nf 4 3 2\n"
    r = inspect_mesh(raw)
    assert r["repeated_coordinate_records"] == 1
    assert r["original_index_topology"]["duplicate_face_records"] == 0
    assert r["exact_coordinate_equivalence_topology"]["duplicate_face_records"] == 1
    assert r["original_index_topology"]["boundary_edges"] == 4
    assert r["exact_coordinate_equivalence_topology"]["boundary_edges"] == 0
    try:
        parse_obj(b"v 0 0 0\nf 1 2 3")
    except ValueError:
        pass
    else:
        raise AssertionError("invalid index accepted")
    print(json.dumps({"self_test":"passed","checks":6}))

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--archive",type=Path)
    p.add_argument("--self-test",action="store_true")
    a = p.parse_args()
    if a.self_test:
        self_test()
        return
    if a.archive is None:
        p.error("--archive required")
    with a.archive.open("rb") as f:
        data = f.read(20_000_001)
    if len(data)>20_000_000 or hashlib.sha256(data).hexdigest()!=PIN:
        raise SystemExit("archive integrity hold")
    rows = []
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        if len(z.infolist())>1000 or sum(x.file_size for x in z.infolist())>200_000_000:
            raise SystemExit("archive size hold")
        for name in sorted(z.namelist()):
            if name.lower().endswith(".obj"):
                raw = z.read(name)
                rows.append({"path":name,"sha256":hashlib.sha256(raw).hexdigest(),**inspect_mesh(raw)})
    if len(rows)!=32:
        raise SystemExit("mesh inventory hold")
    print(json.dumps({"schema":"evercraft.hana.mesh-topology-audit.v1",
        "archive_sha256":PIN,"mesh_count":len(rows),"rows":rows,
        "coordinate_units":"unverified","registration_authorized":False,
        "anatomical_scoring_authorized":False,"clinical_claims_authorized":False,
        "note":"Exact coordinate equivalence is an analytical sensitivity comparison, not mesh repair or proof of anatomical connectivity. Component definition uses vertex adjacency; no self-intersection or orientation validation."},
        indent=2,allow_nan=False))

if __name__ == "__main__":
    main()
