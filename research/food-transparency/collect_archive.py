#!/usr/bin/env python3
"""Bounded, versioned FDA bulk enforcement archive; local research only."""
import argparse
import datetime as dt
import io
import json
import os
from pathlib import Path
import re
import sqlite3
import tempfile
import urllib.request
import zipfile
from collect_fda import sha, encoded, write_once

MANIFEST = "https://api.fda.gov/download.json"
DOC = "https://open.fda.gov/apis/downloads/"
PART = re.compile(r"https://download\.open\.fda\.gov/food/enforcement/food-enforcement-\d+-of-\d+\.json\.zip")
MIB = 1024 * 1024

def fetch(url, limit):
    req = urllib.request.Request(url, headers={"User-Agent":"EvercraftFoodTransparency/0.4"})
    with urllib.request.urlopen(req, timeout=90) as response:
        if response.geturl() != url:
            raise ValueError("unexpected redirect")
        data = response.read(limit + 1)
    if len(data) > limit:
        raise ValueError("download exceeds bound")
    return data

def spec(raw):
    data = json.loads(raw)["results"]["food"]["enforcement"]
    parts = data["partitions"]
    total = data["total_records"]
    date = data["export_date"]
    dt.date.fromisoformat(date)
    if type(total) is not int or not 0 < total <= 250000 or not 1 <= len(parts) <= 8:
        raise ValueError("archive exceeds canary bounds")
    if any(not PART.fullmatch(p["file"]) or type(p["records"]) is not int or p["records"] <= 0 for p in parts):
        raise ValueError("unexpected partition")
    if len({p["file"] for p in parts}) != len(parts) or sum(p["records"] for p in parts) != total:
        raise ValueError("manifest count or uniqueness mismatch")
    return date, total, sorted(parts, key=lambda p:p["file"])

def unpack(data):
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        entries = z.infolist()
        if len(entries) != 1 or entries[0].is_dir() or not entries[0].filename.endswith(".json") or entries[0].file_size > 128*MIB:
            raise ValueError("unexpected archive contents")
        with z.open(entries[0]) as f:
            raw = f.read(128*MIB+1)
        if len(raw) > 128*MIB:
            raise ValueError("expanded archive exceeds bound")
    rows = json.loads(raw)["results"]
    if not isinstance(rows,list) or any(not isinstance(r,dict) for r in rows):
        raise ValueError("invalid source rows")
    return rows

def textfield(row,key):
    value = row.get(key)
    return value if isinstance(value,str) else None

def build(root, manifest, downloader, recheck):
    mh = sha(manifest)
    write_once(root/"manifests"/(mh+".json"),manifest)
    date,total,parts=spec(manifest)
    evidence=[]
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        db=Path(tmp)/"archive.sqlite3"
        with sqlite3.connect(db) as con:
            con.execute("""CREATE TABLE records(
                partition_sha TEXT NOT NULL, row_index INTEGER NOT NULL,
                row_sha TEXT NOT NULL, recall_number TEXT, identity_status TEXT NOT NULL,
                report_date TEXT, classification TEXT, fda_status TEXT, firm TEXT,
                product TEXT, reason TEXT, lot TEXT, distribution TEXT, raw_json TEXT NOT NULL,
                PRIMARY KEY(partition_sha,row_index))""")
            for p in parts:
                raw=downloader(p["file"],32*MIB)
                digest=sha(raw)
                write_once(root/"partitions"/(digest+".zip"),raw)
                rows=unpack(raw)
                if len(rows)!=p["records"]:
                    raise ValueError("partition count mismatch")
                evidence.append({"url":p["file"],"sha256":digest,"records":len(rows)})
                for i,r in enumerate(rows):
                    number=textfield(r,"recall_number")
                    valid=bool(number and number.strip())
                    row=encoded(r)
                    con.execute("INSERT INTO records VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                        (digest,i,sha(row),number,"identified" if valid else "review_required",
                         *(textfield(r,k) for k in ("report_date","classification","status","recalling_firm",
                         "product_description","reason_for_recall","code_info","distribution_pattern")),row.decode()))
            con.execute("CREATE INDEX by_date ON records(report_date)")
            con.execute("CREATE INDEX by_firm ON records(firm)")
            con.execute("CREATE INDEX by_recall ON records(recall_number)")
            n,identified,distinct=con.execute("""SELECT count(*),
                count(CASE WHEN identity_status='identified' THEN 1 END),
                count(DISTINCT CASE WHEN identity_status='identified' THEN recall_number END) FROM records""").fetchone()
            repeats=con.execute("SELECT count(*)-count(DISTINCT row_sha) FROM records").fetchone()[0]
            if n!=total or con.execute("PRAGMA integrity_check").fetchone()[0]!="ok":
                raise ValueError("database validation failed")
        after=recheck()
        ah=sha(after)
        write_once(root/"manifests"/(ah+".json"),after)
        if spec(after)!=spec(manifest):
            raise ValueError("source manifest changed during capture; retry later")
        payload=db.read_bytes()
        dh=sha(payload)
        write_once(root/"indexes"/(dh+".sqlite3"),payload)
    receipt={"mission":"FOOD-TRANSPARENCY-001","status":"bulk_snapshot_indexed",
      "source":MANIFEST,"documentation":DOC,"export_date":date,
      "retrieved_at_utc":dt.datetime.now(dt.timezone.utc).isoformat(),
      "manifest_sha256":mh,"manifest_recheck_sha256":ah,"partitions":evidence,
      "source_reported_records":total,"records":n,"identified_records":identified,
      "review_required_records":n-identified,"distinct_recall_numbers":distinct,
      "additional_rows_sharing_recall_number":identified-distinct,"exact_repeated_rows":repeats,
      "index_sha256":dh,"index_path":str(root/"indexes"/(dh+".sqlite3")),
      "scope":"all manifest-listed FDA food enforcement partitions; not all US recalls or unique events",
      "publication":"held"}
    b=encoded(receipt)
    write_once(root/"receipts"/(sha(b)+".json"),b)
    return receipt

def search(root,digest,q):
    if not re.fullmatch(r"[a-f0-9]{64}",digest):
        raise ValueError("invalid index digest")
    path=root/"indexes"/(digest+".sqlite3")
    if sha(path.read_bytes())!=digest:
        raise ValueError("index hash mismatch")
    con=sqlite3.connect(path.as_uri()+"?mode=ro&immutable=1",uri=True)
    con.row_factory=sqlite3.Row
    try:
        sql="identity_status='identified' AND (instr(lower(coalesce(product,'')),lower(?))>0 OR instr(lower(coalesce(firm,'')),lower(?))>0 OR instr(lower(coalesce(reason,'')),lower(?))>0 OR instr(lower(coalesce(recall_number,'')),lower(?))>0 OR instr(lower(coalesce(lot,'')),lower(?))>0)"
        params=(q,)*5
        count=con.execute("SELECT count(*) FROM records WHERE "+sql,params).fetchone()[0]
        hits=[dict(r) for r in con.execute("SELECT recall_number,report_date,classification,fda_status,firm,product,reason,lot,partition_sha,row_index,row_sha FROM records WHERE "+sql+" ORDER BY report_date DESC,partition_sha,row_index LIMIT 10",params)]
        return {"query":q,"matching_rows":count,"displayed":len(hits),"records":hits,
          "note":"Historical records; exact affected lots and current agency notices determine applicability."}
    finally:
        con.close()

def self_test():
    url="https://download.open.fda.gov/food/enforcement/food-enforcement-0001-of-0001.json.zip"
    rows=[{"recall_number":"TEST","product_description":"apple"},{"recall_number":"TEST","product_description":"pear"},{"product_description":"apple"}]
    rows.append(rows[0])
    manifest=encoded({"results":{"food":{"enforcement":{"export_date":"2026-01-01","total_records":4,"partitions":[{"file":url,"records":4}]}}}})
    buf=io.BytesIO()
    with zipfile.ZipFile(buf,"w",zipfile.ZIP_DEFLATED) as z:
        z.writestr("data.json",encoded({"results":rows}))
    with tempfile.TemporaryDirectory() as d:
        root=Path(d)
        r=build(root,manifest,lambda u,l:buf.getvalue(),lambda:manifest)
        assert (r["records"],r["identified_records"],r["review_required_records"],r["distinct_recall_numbers"],r["exact_repeated_rows"])==(4,3,1,1,1)
        assert search(root,r["index_sha256"],"apple")["matching_rows"]==2
        assert search(root,r["index_sha256"],"' OR 1=1")["matching_rows"]==0
        try:
            build(root,manifest,lambda u,l:b"bad zip",lambda:manifest)
        except zipfile.BadZipFile:
            assert (root/"partitions"/(sha(b"bad zip")+".zip")).exists()
        else:
            raise AssertionError("invalid ZIP accepted")
        changed=manifest.replace(b"2026-01-01",b"2026-01-02")
        try:
            build(root,manifest,lambda u,l:buf.getvalue(),lambda:changed)
        except ValueError:
            pass
        else:
            raise AssertionError("changed manifest accepted")
        assert len(list((root/"receipts").glob("*.json")))==1
    print("FOOD_ARCHIVE_SELF_TEST PASS")

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    mode=p.add_mutually_exclusive_group(required=True)
    mode.add_argument("--self-test",action="store_true")
    mode.add_argument("--live",action="store_true")
    mode.add_argument("--search")
    p.add_argument("--index-sha")
    p.add_argument("--root",type=Path,default=Path(os.environ.get("XDG_STATE_HOME",Path.home()/".local/state"))/"evercraft-food-transparency"/"archive")
    a=p.parse_args()
    if a.self_test:
        self_test()
        return
    root=a.root.resolve()
    root.mkdir(parents=True,exist_ok=True,mode=0o700)
    if a.live:
        r=build(root,fetch(MANIFEST,16*MIB),fetch,lambda:fetch(MANIFEST,16*MIB))
    else:
        if not a.index_sha or not a.search.strip() or len(a.search)>200:
            p.error("search requires --index-sha and a query of 1-200 characters")
        r=search(root,a.index_sha,a.search)
    print(json.dumps(r,indent=2,ensure_ascii=False))

if __name__=="__main__":
    main()
