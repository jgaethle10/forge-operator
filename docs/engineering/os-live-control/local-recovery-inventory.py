#!/usr/bin/env python3
"""Metadata-only local recovery inventory for OS-LIVE-CONTROL-001.
Does not run an ASR engine, read credentials, decrypt/extract archives,
record audio, change a service, or communicate over the network.
"""
import importlib.metadata as md
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys

HOME=Path.home()
REPO=HOME/".local/share/evercraft/forge-operator"
BACKUP=Path("/mnt/c/Users/coach/EvercraftBackups/penguin-fabric-v5-20261203T070158Z-36408291")
TOOLS=("whisper-cli","whisper","whisper.cpp","vosk-transcriber","sherpa-onnx","ffmpeg","ffprobe","pocketsphinx_continuous","ollama")
PACKAGES=("openai-whisper","faster-whisper","vosk","sherpa-onnx","pocketsphinx","ctranslate2","torch","transformers")
ROOTS={"whisper_cache":HOME/".cache/whisper","huggingface_cache":HOME/".cache/huggingface/hub","vosk_cache":HOME/".cache/vosk","sherpa_cache":HOME/".cache/sherpa-onnx","evercraft_models":HOME/".local/share/evercraft/models","pocketsphinx":Path("/usr/share/pocketsphinx/model")}
PATTERN=re.compile(r"whisper|vosk|sherpa|pocketsphinx|(?:^|[-_.])asr(?:[-_.]|$)|desktop[-_ ]?(?:capture|control)|screen[-_ ]?(?:capture|share)|live[-_ ]?control|speech[-_ ]?(?:recognition|to[-_ ]?text)|transcription[-_ ]?engine",re.I)
def metadata(root):
    try:
        if root.is_symlink() or not root.is_dir(): return {"state":"absent_or_symlink","matches":0,"truncated":False}
        count=0; scanned=0; truncated=False
        for directory,dirs,files in os.walk(root,followlinks=False):
            depth=len(Path(directory).relative_to(root).parts)
            dirs[:]=[d for d in dirs if not (Path(directory)/d).is_symlink() and depth<4]
            for name in dirs+files:
                scanned+=1
                if PATTERN.search(name): count+=1
                if scanned>=10000:
                    truncated=True
                    return {"state":"present","matches":count,"scanned":scanned,"truncated":truncated}
        return {"state":"present","matches":count,"scanned":scanned,"truncated":truncated}
    except OSError: return {"state":"unreadable","matches":0,"truncated":False}
def package(name):
    try: return md.version(name)
    except md.PackageNotFoundError: return None
def archive_inventory(root):
    expected={f"chunk-{i:06d}.gpg" for i in range(41)}
    try:
        if root.is_symlink() or not root.is_dir(): return {"state":"absent_or_symlink","expected_chunks":41}
        observed={p.name for p in root.glob("chunk-*.gpg") if stat.S_ISREG(p.lstat().st_mode)}
        return {"state":"name_inventory_only","expected_chunks":41,"present_expected":len(expected&observed),"unexpected_count":len(observed-expected),"all_expected_present":observed==expected,"plaintext_hash_verified":False}
    except OSError: return {"state":"unreadable","expected_chunks":41}
def repo_inventory():
    if not REPO.is_dir(): return {"state":"absent"}
    try:
        p=subprocess.run(["git","-C",str(REPO),"ls-files","-z"],capture_output=True,check=True,timeout=15)
        paths=[x for x in p.stdout.decode("utf-8",errors="replace").split("\0") if x]
        return {"state":"tracked_names_only","tracked_count":len(paths),"candidate_count":sum(bool(PATTERN.search(x)) for x in paths),"forensiscope_contract_tracked":"systemia/forensiscope/transcription-engine.mjs" in paths,"nextgen_doctor_tracked":"systemia/compute/nextgen-remote-doctor.mjs" in paths}
    except (OSError,subprocess.SubprocessError): return {"state":"unavailable"}
def main():
    # No package import, executable invocation (except read-only git ls-files), or config inspection.
    report={"schema":"evercraft.live-control.local-recovery-inventory.v1","scope":"current_host_only","wsl":"microsoft" in os.uname().release.lower() if hasattr(os,"uname") else False,"executables_present":{name:bool(shutil.which(name)) for name in TOOLS},"python_distribution_versions":{name:package(name) for name in PACKAGES},"model_cache_metadata":{name:metadata(root) for name,root in ROOTS.items()},"existing_v5_encrypted_chunks":archive_inventory(BACKUP),"canonical_checkout":repo_inventory(),"engine_execution_verified":False,"archive_plaintext_verified":False,"private_mission_ledger_verified":False,"native_access_granted":False,"audio_captured":False}
    print(json.dumps(report,indent=2,sort_keys=True))
if __name__=="__main__": main()
