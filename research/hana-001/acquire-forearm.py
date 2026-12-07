#!/usr/bin/env python3
"""Acquire one open, versioned forearm archive. No extraction or clinical scoring."""
import argparse
import datetime
import hashlib
import io
import json
import math
import os
from pathlib import Path, PurePosixPath
import stat
import urllib.request
import zipfile

URL = "https://zenodo.org/records/3728255/files/forearm_model.zip?download=1"
MD5 = "2ed767686667e5faeb8c04726776c786"
LIMIT = 20_000_000
UNCOMPRESSED_LIMIT = 200_000_000

def inspect_archive(data):
    if len(data) > LIMIT:
        raise ValueError("archive too large")
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        entries = z.infolist()
        if len(entries) > 1000 or sum(e.file_size for e in entries) > UNCOMPRESSED_LIMIT:
            raise ValueError("archive expansion limit")
        rows, names = [], set()
        for e in entries:
            p = PurePosixPath(e.filename)
            if p.is_absolute() or ".." in p.parts or "\\" in e.filename or e.filename in names or stat.S_ISLNK(e.external_attr >> 16):
                raise ValueError("unsafe or duplicate archive member")
            names.add(e.filename)
            if e.is_dir():
                continue
            row = {"path": e.filename, "bytes": e.file_size, "crc32": f"{e.CRC:08x}"}
            with z.open(e) as f:
                raw = f.read(e.file_size + 1)
            if len(raw) != e.file_size:
                raise ValueError("member size mismatch")
            row["sha256"] = hashlib.sha256(raw).hexdigest()
            if p.suffix.lower() == ".obj":
                low, high = [math.inf]*3, [-math.inf]*3
                vertices = faces = 0
                for line in raw.decode("utf-8-sig", errors="strict").splitlines():
                    fields = line.split()
                    if not fields:
                        continue
                    if fields[0] == "v":
                        if len(fields) < 4:
                            raise ValueError("bad vertex")
                        xyz = [float(x) for x in fields[1:4]]
                        if not all(math.isfinite(x) for x in xyz):
                            raise ValueError("nonfinite vertex")
                        vertices += 1
                        low = [min(a,b) for a,b in zip(low,xyz)]
                        high = [max(a,b) for a,b in zip(high,xyz)]
                    elif fields[0] == "f":
                        faces += 1
                row.update(vertices=vertices, face_records=faces, bounds_raw_units=[low,high] if vertices else None)
            rows.append(row)
        return rows

def self_test():
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("fixture.obj", "v 0 0 0\nv 1 2 3\nv -1 0 0\nf 1 2 3\n")
    r = inspect_archive(b.getvalue())[0]
    assert r["vertices"] == 3 and r["face_records"] == 1 and r["bounds_raw_units"] == [[-1,0,0],[1,2,3]]
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("../unsafe.obj", "v 0 0 0")
    try:
        inspect_archive(b.getvalue())
    except ValueError:
        print("synthetic archive checks passed")
    else:
        raise AssertionError("unsafe path accepted")
    try:
        read_verified_archive(b"not the published archive")
    except ValueError:
        pass
    else:
        raise AssertionError("incorrect publisher checksum accepted")

def read_verified_archive(data):
    if len(data) > LIMIT or hashlib.md5(data).hexdigest() != MD5:
        raise ValueError("published archive checksum or size mismatch")
    return inspect_archive(data)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path)
    parser.add_argument("--local-archive", type=Path, help="Inspect a previously downloaded original; no network call")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        self_test()
        return
    if args.out is None:
        parser.error("--out is required for acquisition")
    out = args.out
    if out.exists():
        raise SystemExit("output must be a new directory")
    if args.local_archive is not None:
        with args.local_archive.open("rb") as f:
            data = f.read(LIMIT+1)
    else:
        request = urllib.request.Request(URL, headers={"User-Agent": "Evercraft-HANA-research/0.1"})
        with urllib.request.urlopen(request, timeout=60) as r:
            data = r.read(LIMIT+1)
    members = read_verified_archive(data)
    receipt = {
        "schema": "evercraft.hana.forearm-acquisition.v1",
        "source": URL,
        "observed_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "acquisition_mode": "local_archive" if args.local_archive is not None else "network_download",
        "doi": "10.5281/zenodo.3728255",
        "authors": ["Noura Hamze", "Matthias Harders", "Markus Walzthoeni", "Fabio Carrillo", "Philipp Fuernstahl"],
        "license": "CC-BY-4.0",
        "archive_bytes": len(data),
        "publisher_md5_verified": True,
        "archive_sha256": hashlib.sha256(data).hexdigest(),
        "members": members,
        "geometry_units": "unverified",
        "coordinate_frame": "unverified",
        "registration_authorized": False,
        "anatomical_scoring_authorized": False,
        "clinical_claims_authorized": False,
    }
    out.mkdir(mode=0o700)
    for name, payload in [("forearm_model.zip",data),("acquisition.receipt.json",(json.dumps(receipt,indent=2,allow_nan=False)+"\n").encode())]:
        with open(out/name, "xb") as f:
            os.fchmod(f.fileno(),0o600)
            f.write(payload)
    print(json.dumps({"status":"archive_verified_inspected","members":len(members),"sha256":receipt["archive_sha256"]}))

if __name__ == "__main__":
    main()
