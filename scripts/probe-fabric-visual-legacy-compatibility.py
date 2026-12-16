#!/usr/bin/env python3
"""Static compatibility inventory, not a sanitizer or rendering authorization.
Read only the independently anchored archive; never execute or fetch markup.
Report aggregate features and reference classifications, not private URLs/text.
"""
import collections
import hashlib
from html.parser import HTMLParser
import json
import os
from pathlib import Path, PurePosixPath
import posixpath
import re
import stat
import sys
from urllib.parse import urlsplit, urljoin, unquote
import xml.etree.ElementTree as ET

ORIGIN = "https://fabric.systemiacommandcenters.com"
MAX_DOC = 32*1024*1024
REFS = {"src","href","action","formaction","poster","data","background"}
ACTIVE = {"script","iframe","object","embed","form","input","button","foreignobject","animate","animatetransform","animatemotion","set"}
CSS_URL = re.compile(r"url\s*\(\s*['\"]?([^)'\"\s]+)", re.I)

def classify(value, source, files):
    value = value.strip()
    if not value or value.startswith("#"):
        return "empty_or_fragment"
    try:
        u = urlsplit(urljoin(ORIGIN+"/visuals/"+source,value))
    except ValueError:
        return "unresolved"
    if u.scheme in {"data","blob","javascript","mailto","tel"}:
        return "scheme_"+u.scheme
    if u.scheme not in {"http","https"}:
        return "other_scheme"
    if u.netloc != urlsplit(ORIGIN).netloc or u.scheme != "https":
        return "external_origin"
    if not u.path.startswith("/visuals/"):
        return "same_origin_other_surface"
    if u.query:
        return "visual_query_variant"
    key = unquote(u.path[len("/visuals/"):])
    if not key or key.endswith("/"):
        key += "index.html"
    return "archived_visual_reference" if key in files else "missing_visual_reference"

def local_name(name):
    return name.rsplit("}",1)[-1].rsplit(":",1)[-1].lower()

class Inventory:
    def __init__(self, source, files):
        self.source,self.files=source,files
        self.features=collections.Counter()
        self.references=collections.Counter()
    def ref(self,value):
        self.references[classify(value,self.source,self.files)]+=1
    def css(self,value):
        for match in CSS_URL.finditer(value):
            self.ref(match.group(1))
            self.features["css_url_tokens"]+=1
        if re.search(r"@import\b",value,re.I):
            self.features["css_import_markers"]+=1
    def tag(self,tag,attrs):
        tag=local_name(tag)
        if tag in ACTIVE or tag in {"style","link","a","image","img","video","audio","base","meta","use"}:
            self.features["tag_"+tag]+=1
        for name,value in attrs:
            name=local_name(name)
            if name.startswith("on"):
                self.features["event_attributes"]+=1
            if name in {"srcdoc","srcset","http-equiv"}:
                self.features["attribute_"+name]+=1
            if not isinstance(value,str):
                continue
            if name in REFS:
                self.ref(value)
            if name=="style":
                self.features["inline_style_attributes"]+=1
            if "url(" in value.lower() or name=="style":
                self.css(value)
    def result(self):
        return {"features":dict(sorted(self.features.items())),"references":dict(sorted(self.references.items()))}

class HTML(HTMLParser):
    def __init__(self, inventory):
        super().__init__(convert_charrefs=True)
        self.inventory=inventory
        self.in_style=False
    def handle_starttag(self,tag,attrs):
        self.inventory.tag(tag,attrs)
        if tag=="style":
            self.in_style=True
    def handle_startendtag(self,tag,attrs):
        self.inventory.tag(tag,attrs)
    def handle_endtag(self,tag):
        if tag=="style":
            self.in_style=False
    def handle_data(self,data):
        if self.in_style:
            self.inventory.css(data)

def analyze(raw,source,files):
    inv=Inventory(source,files)
    text=raw.decode("utf-8",errors="strict")
    if source.endswith(".html"):
        parser=HTML(inv)
        parser.feed(text)
        parser.close()
        inv.features["html_documents"]+=1
    elif source.endswith(".svg"):
        # Disallow any entity or DTD declarations before XML parsing.
        if re.search(r"<!\s*(?:DOCTYPE|ENTITY)\b",text,re.I):
            inv.features["svg_dtd_or_entity_hold"]+=1
        else:
            root=ET.fromstring(text)
            if local_name(root.tag)!="svg":
                raise ValueError("not_svg")
            for element in root.iter():
                inv.tag(element.tag,element.attrib.items())
                if local_name(element.tag)=="style":
                    inv.css(element.text or "")
            inv.features["svg_documents"]+=1
    return inv.result()

def read_exact(rootfd,entry):
    parts=PurePosixPath(entry["path"]).parts
    if len(parts) not in (1,2) or any(p in {".","..","/"} for p in parts):
        raise ValueError("unsafe_path")
    fd=os.dup(rootfd)
    try:
        if len(parts)==2:
            child=os.open(parts[0],os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW,dir_fd=fd)
            os.close(fd);fd=child
        f=os.open(parts[-1],os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_NOATIME,dir_fd=fd)
        try:
            st=os.fstat(f)
            if not stat.S_ISREG(st.st_mode) or st.st_uid!=os.getuid() or st.st_nlink!=1 or st.st_mode&0o022 or st.st_size!=entry["bytes"] or st.st_size>MAX_DOC:
                raise ValueError("unsafe_document")
            with os.fdopen(os.dup(f),"rb") as stream:
                raw=stream.read(MAX_DOC+1)
            if len(raw)!=st.st_size or hashlib.sha256(raw).hexdigest()!=entry["sha256"]:
                raise ValueError("document_digest_mismatch")
            after=os.fstat(f)
            if (st.st_dev,st.st_ino,st.st_size,st.st_mtime_ns,st.st_ctime_ns)!=(after.st_dev,after.st_ino,after.st_size,after.st_mtime_ns,after.st_ctime_ns):
                raise ValueError("document_changed")
            return raw
        finally:
            os.close(f)
    finally:
        os.close(fd)

def measure(archive,digest):
    # Existing verifier checks every archived file and completion receipt.
    import importlib.util
    spec=importlib.util.spec_from_file_location("archive_verifier",Path(__file__).with_name("verify-fabric-visual-archive.py"))
    verifier=importlib.util.module_from_spec(spec);spec.loader.exec_module(verifier)
    before=verifier.verify(archive,digest)
    fd=os.open(archive,verifier.FLAGS)
    try:
        manifest,raw=verifier.read_json(fd,"inventory.json",2*1024*1024)
        if hashlib.sha256(raw).hexdigest()!=digest:
            raise ValueError("inventory_digest_mismatch")
        results={}
        for role in ("standalone","managed"):
            entries=manifest[role]["files"]
            if len(entries)!=47:
                raise ValueError("unexpected_archive_size")
            files={e["path"] for e in entries}
            if len(files)!=47:
                raise ValueError("duplicate_path")
            feature,ref,types=collections.Counter(),collections.Counter(),collections.Counter()
            documents=collections.Counter()
            child=os.open(role,verifier.FLAGS,dir_fd=fd)
            try:
                for e in entries:
                    suffix=PurePosixPath(e["path"]).suffix.lower()
                    kind={".html":"html",".svg":"svg",".json":"json",".png":"raster",".jpeg":"raster",".jpg":"raster",".webp":"raster"}.get(suffix,"other")
                    types[kind]+=1
                    if kind not in {"html","svg"}:
                        continue
                    result=analyze(read_exact(child,e),e["path"],files)
                    feature.update(result["features"]);ref.update(result["references"])
                    for name,value in result["features"].items():
                        if value:
                            documents[name]+=1
            finally:
                os.close(child)
            results[role]={"file_types":dict(types),"feature_occurrences":dict(feature),"documents_with_feature":dict(documents),"reference_occurrences":dict(ref)}
        if verifier.verify(archive,digest)!=before:
            raise ValueError("archive_changed")
        return {"schema":"evercraft.visual-legacy-static-compatibility.v1","status":"STATIC_COMPATIBILITY_MEASURED",**results,
          "inventory_digest_matched":True,"archive_bytes_preserved":True,"static_inventory_only":True,
          "script_execution_performed":False,"network_fetch_performed":False,"sanitization_verified":False,
          "legacy_html_svg_parity":False,"publication_authority":False,"production_mutations":0,"cutover_authorized":False}
    finally:
        os.close(fd)

def self_test():
    files={"a/index.html","a/poster.svg","a/image.png","index.html"}
    x=analyze(b'<html><script>fetch("hidden")</script><img src="image.png" onload="x()"><a href="https://external.invalid/pay">pay</a><style>x{background:url(poster.svg)}</style><form action="/api/visuals/ingest"></form></html>',"a/index.html",files)
    assert x["features"]["tag_script"]==1
    assert x["features"]["event_attributes"]==1
    assert x["references"]["archived_visual_reference"]==2
    assert x["references"]["external_origin"]==1
    assert x["references"]["same_origin_other_surface"]==1
    x=analyze(b'<svg xmlns="http://www.w3.org/2000/svg"><image href="image.png"/><animate attributeName="x"/><foreignObject/></svg>',"a/poster.svg",files)
    assert x["features"]["tag_animate"]==1 and x["features"]["tag_foreignobject"]==1
    assert x["references"]["archived_visual_reference"]==1
    assert analyze(b'<!DOCTYPE svg [<!ENTITY a "x">]><svg/>',"a/poster.svg",files)["features"]["svg_dtd_or_entity_hold"]==1
    assert classify("missing.svg","a/index.html",files)=="missing_visual_reference"
    assert classify("javascript:alert(1)","a/index.html",files)=="scheme_javascript"
    print("STATIC_COMPATIBILITY_FIXTURE_PASS=true")

if __name__=="__main__":
    try:
        if sys.argv[1:]==["--self-test"]:
            self_test()
        elif len(sys.argv)==3 and re.fullmatch(r"[a-f0-9]{64}",sys.argv[2]):
            print(json.dumps(measure(Path(sys.argv[1]),sys.argv[2]),indent=2,sort_keys=True))
        else:
            raise ValueError("explicit_archive_and_digest_required")
    except Exception as exc:
        # Never emit markup, paths or exception payloads.
        print(json.dumps({"status":"HOLD","reason":type(exc).__name__,"production_mutations":0,"cutover_authorized":False}))
        sys.exit(2)
