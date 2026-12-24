#!/usr/bin/env python3
"""Qualify pinned upstream research archive without extracting or executing it."""
import hashlib
import json
import pathlib
import re
import sys
import tarfile
import urllib.request

TAG = "b12110"
NAME = "llama-b12110-bin-ubuntu-x64.tar.gz"
API = "https://api.github.com/repos/ggml-org/llama.cpp/releases/tags/" + TAG
URL = "https://github.com/ggml-org/llama.cpp/releases/download/" + TAG + "/" + NAME
MAX_BYTES = 256 * 1024 * 1024

class HTTPSOnly(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not newurl.startswith("https://"):
            raise ValueError("non-HTTPS redirect")
        return super().redirect_request(req, fp, code, msg, headers, newurl)

def select(doc):
    if doc.get("tag_name") != TAG:
        raise ValueError("release tag mismatch")
    a = [a for a in doc["assets"] if a.get("name") == NAME]
    if len(a) != 1:
        raise ValueError("exact asset unavailable")
    a = a[0]
    if a.get("browser_download_url") != URL or not re.fullmatch(r"sha256:[a-f0-9]{64}", a.get("digest") or ""):
        raise ValueError("missing provider digest or unexpected URL")
    if type(a.get("size")) is not int or not 0 < a["size"] <= MAX_BYTES:
        raise ValueError("invalid archive size")
    return a

def main(root):
    opener = urllib.request.build_opener(HTTPSOnly())
    headers = {"User-Agent": "Evercraft-research-qualification/1", "Accept": "application/vnd.github+json"}
    with opener.open(urllib.request.Request(API, headers=headers), timeout=30) as response:
        data = response.read(4 * 1024 * 1024 + 1)
    if len(data) > 4 * 1024 * 1024:
        raise ValueError("oversized metadata")
    doc = json.loads(data)
    a = select(doc)
    target = root / NAME
    h = hashlib.sha256()
    total = 0
    with target.open("xb") as out:
        with opener.open(urllib.request.Request(URL, headers={"User-Agent": headers["User-Agent"]}), timeout=60) as response:
            while True:
                buf = response.read(1024 * 1024)
                if not buf:
                    break
                total += len(buf)
                if total > a["size"]:
                    raise ValueError("download exceeds published size")
                h.update(buf)
                out.write(buf)
    if total != a["size"] or "sha256:" + h.hexdigest() != a["digest"]:
        raise ValueError("archive integrity mismatch; do not use")
    candidates = []
    members = 0
    with tarfile.open(target, "r:gz") as archive:
        for m in archive:
            members += 1
            if members > 10000:
                raise ValueError("too many archive entries")
            p = pathlib.PurePosixPath(m.name)
            if p.is_absolute() or ".." in p.parts:
                raise ValueError("unsafe member path")
            if m.isfile() and p.name in ("llama-debug", "llama-eval-callback", "llama-cli"):
                candidates.append({"name": m.name, "bytes": m.size})
    receipt = {"schema":"evercraft.instrument-archive-qualification.v1","tag":TAG,"prerelease":doc.get("prerelease"),
        "asset":NAME,"published_digest":a["digest"],"observed_sha256":h.hexdigest(),"bytes":total,
        "archive_members":members,"candidates":candidates,
        "extracted":False,"executed":False,"activation_vectors":0,
        "limitation":"Provider digest match is not independent build attestation or proof of safe code."}
    with (root/"qualification.json").open("x") as out:
        json.dump(receipt,out,indent=2)
    print(json.dumps(receipt,indent=2))

if __name__ == "__main__":
    main(pathlib.Path(sys.argv[1]))
