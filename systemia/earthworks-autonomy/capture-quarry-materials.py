"""Download six public CC0 maps into a new local review directory. No runtime network dependency."""
import hashlib
import json
import pathlib
import sys
import urllib.parse
import urllib.request

MAX = 12_000_000
HOSTS = {"api.polyhaven.com", "dl.polyhaven.org", "download.polyhaven.com"}
def validate_url(url):
    p = urllib.parse.urlsplit(url)
    if p.scheme != "https" or p.hostname not in HOSTS or p.username or p.password or p.port not in (None, 443):
        raise ValueError("unapproved asset host")
    return url
class Redirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        validate_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)
opener = urllib.request.build_opener(Redirect())
def get(url, max_bytes):
    req = urllib.request.Request(validate_url(url), headers={"User-Agent":"Evercraft-EarthWorks-AssetReview/1.0"})
    with opener.open(req, timeout=45) as resp:
        validate_url(resp.geturl())
        data = resp.read(max_bytes + 1)
        if not data or len(data) > max_bytes:
            raise ValueError("asset byte budget")
        return data
MAP_KEYS = {"diff": ("Diffuse", "diff", "diffuse"), "nor_gl": ("nor_gl",), "rough": ("Rough", "rough", "Roughness", "roughness")}
def select_map(manifest, kind):
    if not isinstance(manifest, dict):
        raise ValueError("provider manifest is not an object")
    for key in MAP_KEYS[kind]:
        entry = manifest.get(key)
        if isinstance(entry, dict):
            item = entry.get("1k", {}).get("jpg")
            if isinstance(item, dict):
                return key, item
    raise ValueError("missing 1k JPG for "+kind+"; available keys: "+", ".join(sorted(manifest)))
def main():
    out = pathlib.Path(sys.argv[1])
    out.mkdir(mode=0o700, parents=False, exist_ok=False)
    records = []
    for surface in ("muddy_tracks", "rock_ground"):
        api = "https://api.polyhaven.com/files/" + surface
        raw = get(api, 2_000_000)
        (out / (surface + "-metadata.json")).write_bytes(raw)
        manifest = json.loads(raw)
        for kind in ("diff", "nor_gl", "rough"):
            provider_key, item = select_map(manifest, kind)
            print("MAP:", surface, kind, "->", provider_key, flush=True)
            size = item["size"]
            md5 = item["md5"]
            if type(size) is not int or not 0 < size <= MAX or not isinstance(md5,str) or len(md5)!=32:
                raise ValueError("invalid source metadata")
            data = get(item["url"], size)
            if len(data)!=size or hashlib.md5(data).hexdigest()!=md5.lower() or not data.startswith(b"\xff\xd8\xff"):
                raise ValueError("source integrity mismatch")
            filename = surface+"-"+kind+".jpg"
            (out/filename).write_bytes(data)
            records.append({"file":filename,"provider_key":provider_key,"source":item["url"],"asset_page":"https://polyhaven.com/a/"+surface,"declared_license":"CC0-1.0","bytes":size,"md5":md5,"sha256":hashlib.sha256(data).hexdigest()})
    receipt={"schema":"evercraft.earthworks.terrain-intake.v1","files":records,"provider":"Poly Haven","visualReviewPassed":False,"productionImportAuthorized":False}
    (out/"receipt.json").write_text(json.dumps(receipt,indent=2)+"\n")
    print(json.dumps(receipt,indent=2))
    print("TERRAIN_MAP_INTEGRITY=PASS")
if __name__=="__main__":
    main()
