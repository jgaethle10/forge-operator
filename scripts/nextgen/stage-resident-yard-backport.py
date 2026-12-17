#!/usr/bin/env python3
"""Reproduce the physically tested narrow Yard backport; never install it."""
import hashlib
import sys
from pathlib import Path

OLD="f36a121e8c872ca7d1f72990a2320266adda640b"
CANDIDATE="7e4158162e3c02806afca4c0ce2a04f780770aa9"
RESULT="c9f3c7db1bc64a0701f199cdf8613bb655e9d5ea"
def blob(data):
    return hashlib.sha1(f"blob {len(data)}\0".encode()+data).hexdigest()
def require(ok, reason):
    if not ok:
        raise RuntimeError(reason)
def section(source,start,end):
    require(source.count(start)==1,"unexpected section count")
    i=source.index(start)
    j=source.index(end,i+len(start))
    return source[i:j]
def main():
    require(len(sys.argv)==4,"usage: old-yard candidate-yard new-staged-file")
    src,candidate,out=map(Path,sys.argv[1:])
    a,b=src.read_bytes(),candidate.read_bytes()
    require(blob(a)==OLD,"installed source drift")
    require(blob(b)==CANDIDATE,"candidate source mismatch")
    old,new=a.decode(),b.decode()
    for start,old_end,new_end in [
        ("  #persist(record) {","  #secretFile(","  #secretFile("),
        ("  async remoteCapacityGrant(","  remoteCapacityBrokerReceipt(","  async drainSabanNodeSeedIntents("),
    ]:
        old=old.replace(section(old,start,old_end),section(new,start,new_end),1)
    needle="  async #remoteDeviceAuthorization("
    require("  withdrawBrokerPublicRoute(" not in old,"unexpected installed hold method")
    old=old.replace(needle,section(new,"  withdrawBrokerPublicRoute(",needle)+needle,1)
    data=old.encode()
    require(blob(data)==RESULT,"physically tested backport hash mismatch")
    require(not out.exists() and not out.is_symlink(),"output already exists")
    with out.open("xb") as f:
        f.write(data)
    print("BACKPORT_REPRODUCED="+RESULT)
    print("LIVE_SOURCE_CHANGED=false")
if __name__=="__main__":
    main()
