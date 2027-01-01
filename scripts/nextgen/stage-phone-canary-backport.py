#!/usr/bin/env python3
"""Stage only the existing phone canary on the exact historical NextGen release.
Never installs, promotes, modifies policy, reads credentials, or starts a clock.
"""
import hashlib
import json
import pathlib
import subprocess
import sys

BASE = "62744afb7550af005860719294476623dd9678ef"
SOURCE = "711f526f75921e62e4c0144d3f195187986ad12a"
RUNNER = "systemia/organism/kaidance-company-heartbeat-runner.mjs"
CANARY = "systemia/mission-bridge/resident-phone-canary.mjs"
PINS = {
    (BASE, RUNNER): "530396f57729df4e90c599f7601e952534ca33a5",
    (SOURCE, RUNNER): "2ed711e8f2c61677d228800841b2b94b03216485",
    (SOURCE, CANARY): "8f83daaeb92015f9610713eeeffb6806c73eebbe",
}
PAIRS = [
  [
    "import {runResearchCourierTick} from '../wing-courier/kaidance-research-custody.mjs';",
    "\nimport {runResidentPhoneCanary} from '../mission-bridge/resident-phone-canary.mjs';"
  ],
  [
    "  const researchCourier=await runResearchCourierTick({\n   githubActions:process.env.GITHUB_ACTIONS==='true',companyDuplicate:result.duplicate,\n   tick:result.tick,companyOutDir:path.resolve(outDir)\n  });",
    "\n  const phoneBridge=await runResidentPhoneCanary({\n   githubActions:process.env.GITHUB_ACTIONS==='true',companyDuplicate:result.duplicate,\n   tick:result.tick,companyOutDir:path.resolve(outDir)\n  });"
  ],
  [
    "   research_courier:researchCourier,",
    "\n   phone_bridge_canary:phoneBridge,"
  ]
]
def blob(data):
    return hashlib.sha1(f"blob {len(data)}\0".encode()+data).hexdigest()

def read(repo, ref, name):
    data = subprocess.check_output(["git","-C",str(repo),"show",ref+":"+name])
    if blob(data) != PINS[(ref,name)]:
        raise RuntimeError("source_pin_mismatch")
    return data

def main():
    if len(sys.argv) != 3:
        raise SystemExit("usage: stage-phone-canary-backport.py REPOSITORY NEW_PRIVATE_STAGE_DIR")
    repo = pathlib.Path(sys.argv[1]).resolve(strict=True)
    out = pathlib.Path(sys.argv[2]).absolute()
    if out.exists() or out.is_symlink() or out.parent.resolve(strict=True) != out.parent or out.is_relative_to(repo):
        raise RuntimeError("new_external_stage_required")
    base = read(repo,BASE,RUNNER).decode()
    reviewed = read(repo,SOURCE,RUNNER).decode()
    module = read(repo,SOURCE,CANARY)
    if "runResidentPhoneCanary" in base:
        raise RuntimeError("existing_canary_reconcile_first")
    result = base
    for anchor, addition in PAIRS:
        if result.count(anchor)!=1 or addition.strip() not in reviewed:
            raise RuntimeError("source_anchor_mismatch")
        result = result.replace(anchor,anchor+addition,1)
    reverse = result
    for anchor,addition in reversed(PAIRS):
        reverse = reverse.replace(anchor+addition,anchor,1)
    if reverse != base:
        raise RuntimeError("unrelated_changes_detected")
    out.mkdir(mode=0o700)
    for name,data in ((RUNNER,result.encode()),(CANARY,module)):
        target=out/name
        target.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
        with target.open("xb") as handle:
            handle.write(data)
        subprocess.run(["node","--check",str(target)],check=True)
    receipt={"schema":"evercraft.phone-bridge.backport-stage.v1",
        "base":BASE,"reviewed_source":SOURCE,
        "files":{RUNNER:blob(result.encode()),CANARY:blob(module)},
        "state":"staged_review_required","active_release_changed":False,
        "policy_enabled":False,"execution_authorized":False}
    with (out/"stage-receipt.json").open("x") as handle:
        json.dump(receipt,handle,indent=2)
    print(json.dumps(receipt,indent=2))

if __name__=="__main__":
    main()
