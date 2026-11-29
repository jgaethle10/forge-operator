#!/usr/bin/env python3
"""Stage the exact approved AIW public beta + branded HTML on NextGen.

Offline only after receipt/exporter inputs supplied. No HTTP server, DNS,
router edits, Caddy edits, published release or service restarts.
"""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import sys
import tarfile
import tempfile

ARCHIVE_SHA = "47d8da45c45db533cad3556766195e077f62070bd683e5b90f120b01c32e16c7"
BRANDED_HTML_SHA = "7dc0c40e22ab1a94500a20574820cd66689b5e866b546eafeb29da28c3214472"
SOURCE_COMMIT = "270291e8a8c3b32f10ca3f6dc47142e9e3542238"
COURIER_PAYLOAD = "artifacts/aiw-public-beta/" + SOURCE_COMMIT + ".tar.gz"
FILES = {
    "index.html", "about.html", "data/states.json", "data/states.geojson",
    "data/wa-summary.json", "data/wa-bridges.json", "vendor/leaflet.js",
    "vendor/leaflet.css", "vendor/LEAFLET-LICENSE",
    "vendor/US-ATLAS-LICENSE", "robots.txt", "release.json", "SHA256SUMS",
}
RELEASE_ID = SOURCE_COMMIT + "-" + ARCHIVE_SHA[:12] + "-evercraft-brand-v2"

def digest(b):
    return hashlib.sha256(b).hexdigest()

def require(ok, text):
    if not ok: raise ValueError("STAGE HOLD: " + text)

def read_source(archive, receipt):
    raw = archive.read_bytes()
    require(len(raw) < 25_000_000 and digest(raw) == ARCHIVE_SHA, "original archive hash mismatch")
    r = json.loads(receipt.read_text())
    for k,v in {
        "schema": "evercraft.aiw.github-courier.v1",
        "source_commit": SOURCE_COMMIT,
        "archive_sha256": ARCHIVE_SHA,
        "payload_path": COURIER_PAYLOAD,
        "kind": "public-federal-static-data-only",
        "public_deployed": False,
    }.items():
        require(r.get(k) == v, "GitHub courier receipt mismatch: " + k)
    require(r.get("archive_bytes") == len(raw), "courier size mismatch")
    with tarfile.open(archive, "r:gz") as tar:
        members = tar.getmembers()
        require(len(members) == len(FILES) and {m.name for m in members} == FILES,
                "archive membership mismatch")
        require(all(m.isfile() and m.size < 10_000_000 and m.size > 0
                    and m.name == str(Path(m.name))
                    and not Path(m.name).is_absolute() and ".." not in Path(m.name).parts
                    for m in members), "archive unsafe link, path or size")
        data = {m.name: tar.extractfile(m).read() for m in members}
    return data

def validate(data):
    require(set(data) == FILES, "release file membership mismatch")
    m = json.loads(data["release.json"])
    expected = {
        "schema": "evercraft.aiw.public-beta-static.v1",
        "source_commit": SOURCE_COMMIT,
        "national_state_summaries_2025": 52,
        "geography_boundaries": 56,
        "wa_2026_total": 8619, "wa_2026_poor": 403,
        "wa_2026_deep_records": 8618,
        "public_release_ready": False,
        "public_url_verified": False,
        "national_2026_complete": False,
    }
    for k,v in expected.items():
        require(m.get(k) == v, "incorrect manifest: " + k)
    require(set(m.get("files", {})) == FILES - {"release.json", "SHA256SUMS"},
            "manifest file list mismatch")
    for name, value in m["files"].items():
        require(digest(data[name]) == value, "manifest file digest mismatch: " + name)
    lines = data["SHA256SUMS"].decode("ascii").splitlines()
    require(len(lines) == len(FILES) - 1, "incomplete SHA256SUMS")
    names = set()
    for line in lines:
        require(re.fullmatch(r"[0-9a-f]{64}  [a-zA-Z0-9/_.-]+", line) is not None,
                "invalid checksum line")
        name = line[66:]
        require(name in data and name not in names, "wrong checksum file")
        names.add(name)
        require(digest(data[name]) == line[:64], "SHA256SUMS digest mismatch: " + name)
    require(names == FILES - {"SHA256SUMS"}, "missing checksum entries")
    geo = json.loads(data["data/states.geojson"])
    states = json.loads(data["data/states.json"])
    wa = json.loads(data["data/wa-summary.json"])
    bridges = json.loads(data["data/wa-bridges.json"])
    require(len(geo["features"]) == 56 and len(states["states"]) == 52,
            "national source coverage failed")
    require(wa["records"] == 8619 and wa["conditions"]["P"] == 403
            and len(bridges["bridges"]) == 8618, "Washington data failed")
    return m

def branded_copy(original, exporter):
    m = validate(original)
    spec = importlib.util.spec_from_file_location("aiw_pinned_brand_exporter", exporter)
    require(spec and spec.loader, "invalid pinned brand exporter")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    require(module.AIW_BRAND_REVISION == "evercraft-bridge-compass-20261120",
            "unexpected brand revision")
    new_page = module.apply_brand_to_public(original["index.html"].decode("utf8")).encode("utf8")
    require(digest(new_page) == BRANDED_HTML_SHA,
            "new page differs from Penguin's verified branded HTML")
    result = dict(original)
    result["index.html"] = new_page
    m["branding_revision"] = module.AIW_BRAND_REVISION
    m["files"]["index.html"] = BRANDED_HTML_SHA
    result["release.json"] = (json.dumps(m, sort_keys=True, separators=(",", ":"),
                                      ensure_ascii=False) + "\n").encode("utf8")
    result["SHA256SUMS"] = "".join(
        digest(result[name]) + "  " + name + "\n"
        for name in sorted(FILES - {"SHA256SUMS"})
    ).encode("ascii")
    for name in FILES - {"index.html", "release.json", "SHA256SUMS"}:
        require(result[name] == original[name], "nonbranding asset unexpectedly changed")
    validate(result)
    return result

def stage(root, payload):
    require(root.is_absolute() and not root.is_symlink(), "unsafe NextGen stage root")
    require(str(root) not in {"/", "/srv", "/etc", "/tmp", "/var"}, "unsafe stage location")
    require(not root.exists() or root.is_dir(), "stage root is not a directory")
    root.mkdir(parents=True, exist_ok=True)
    final = root / RELEASE_ID
    if final.exists():
        require(final.is_dir() and not final.is_symlink(), "existing release path is unsafe")
        for name,data in payload.items():
            p = final / name
            require(p.is_file() and not p.is_symlink() and p.read_bytes() == data,
                    "existing release content differs: " + name)
        return final, False
    scratch = Path(tempfile.mkdtemp(prefix=".aiw-stage-", dir=root))
    try:
        for name,data in payload.items():
            p = scratch / name
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(data)
            p.chmod(0o644)
        for p in scratch.rglob("*"):
            if p.is_dir(): p.chmod(0o755)
        scratch.chmod(0o755)
        scratch.rename(final)
    except BaseException:
        shutil.rmtree(scratch, ignore_errors=True)
        raise
    return final, True

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--archive",type=Path,required=True)
    ap.add_argument("--receipt",type=Path,required=True)
    ap.add_argument("--exporter",type=Path,required=True)
    ap.add_argument("--stage-root",type=Path,required=True)
    args=ap.parse_args()
    require(os.geteuid() != 0, "stage as normal NextGen user, not root")
    for file in (args.archive,args.receipt,args.exporter):
        require(file.is_file() and not file.is_symlink(), "missing/symlinked input: "+str(file))
    original = read_source(args.archive,args.receipt)
    validate(original)
    brand = branded_copy(original,args.exporter)
    root=args.stage_root.expanduser().resolve()
    require(str(root).startswith(str(Path.home().resolve())+os.sep),
            "NextGen stage must be within owner's home")
    p,new=stage(root,brand)
    print("AIW_NEXTGEN_BRANDED_STAGING=VERIFIED")
    print("aiw_release_directory="+str(p))
    print("same_branded_html_sha256_as_penguin="+BRANDED_HTML_SHA)
    print("federal_data_files_unchanged=true")
    print("release_staged_new="+str(new).lower())
    print("public_route_changed=false")
    print("penguin_changed=false")
    print("windows_firewall_changed=false")
    print("dns_or_router_changed=false")
    print("public_reachability=NOT_PROVEN")
    print("local_preview_command=python3 -m http.server 8896 --bind 127.0.0.1 --directory "+str(p))

if __name__=="__main__":
    try: main()
    except Exception as e:
        print("AIW_NEXTGEN_STAGE_HELD="+str(e)[:300],file=sys.stderr)
        sys.exit(1)
