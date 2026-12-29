#!/usr/bin/env python3
"""Evercraft Voice Foundry | safe owned-node operator launch.

Fail closed on missing local dependencies. Explicitly disable remote model
weight resolution at runtime. Starts only the PRIVATE 127.0.0.1 studio.
This is not a public/iPhone gateway and cannot publish commercial audio.

Usage on Evercraft Node001/Node002 with already provisioned native weights:
  python3 systemia/media-studio/start-voice-foundry-owned.py --check-only
  python3 systemia/media-studio/start-voice-foundry-owned.py --start --port 8766

No pip installs, no DigitalOcean/TinyFish/Base44/Opera, no external runtime,
no background daemon or changes to Penguin/NextGen services by default.
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import subprocess
import stat
import urllib.request
import time

HERE=Path(__file__).resolve().parent
APP=HERE/"voice-foundry-local-studio.py"
BELLA=HERE/"bella-pilot-browser.py"
REQUIRED_MODULES=("kokoro","torch","soundfile","numpy")
REQUIRED_BINARIES=("ffmpeg","ffprobe","espeak-ng")
OFFLINE_ENV={
    "HF_HUB_OFFLINE":"1",
    "TRANSFORMERS_OFFLINE":"1",
    "HF_DATASETS_OFFLINE":"1",
    "TOKENIZERS_PARALLELISM":"false",
}
HOST="127.0.0.1"


def inspect_environment():
    modules={name:importlib.util.find_spec(name) is not None
             for name in REQUIRED_MODULES}
    binaries={name:shutil.which(name) is not None
              for name in REQUIRED_BINARIES}
    return {
        "schema":"evercraft.voice-foundry.owned-operator-preflight.v1",
        "installedModules":modules,
        "availableBinaries":binaries,
        "localDependenciesPresent":all(modules.values()) and all(binaries.values()),
        "modelWeightsVerifiedCached":False,
        "networkModelResolutionAllowed":False,
        "runtimeHost":HOST,
        "publicServiceDeployed":False,
        "iphoneRemoteServiceEnabled":False,
        "releaseApproved":False,
    }


def load_bella_pilot():
    spec=importlib.util.spec_from_file_location("bella_pilot_operator",BELLA)
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def bella_preflight():
    """Metadata-only; no model import, credentials disclosed or inference call."""
    result=inspect_environment()
    result["schema"]="evercraft.bella.owned-preflight.v1"
    result["nodeAvailable"]=shutil.which("node") is not None
    result["pilotSourcePresent"]=BELLA.is_file()
    result["originalPilotReplayAvailable"]=False
    result["ravenLoopbackLocalProviderReported"]=False
    result["privateGatewayTokenReady"]=False
    result["inferencePerformed"]=False
    result["localAsrOptIn"]=os.environ.get("BELLA_COACH_LOCAL_ASR")=="1"
    result["localAsrConfigurationPresent"]=False
    result["localAsrPinsVerified"]=False
    result["nativeAudioVerified"]=False
    result["customerUseAuthorized"]=False
    if not result["pilotSourcePresent"]:
        return result
    module=load_bella_pilot()
    if result["localAsrOptIn"]:
        try:
            module.local_asr_config()
            result["localAsrConfigurationPresent"]=True
        except (ValueError,OSError):
            pass
    if result["nodeAvailable"]:
        try:
            result["originalPilotReplayAvailable"]=module.review_fixture("callback")["route"]=="callback_request_review"
        except (ValueError,OSError):
            pass
    # Health metadata is not a model validation or an authenticated runtime receipt.
    try:
        opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),module.NoRedirect())
        with opener.open("http://127.0.0.1:4322/health",timeout=2) as response:
            raw=response.read(16385)
            if len(raw)<=16384 and response.status==200:
                row=json.loads(raw)
                result["ravenLoopbackLocalProviderReported"]=(isinstance(row,dict) and
                    row.get("ok") is True and row.get("service")=="raven-inference-gateway" and
                    row.get("provider")=="ollama" and row.get("loopback_only") is True and
                    row.get("local_only_constraint_supported") is True)
    except (OSError,ValueError):
        pass
    try:
        module.read_gateway_token()
        result["privateGatewayTokenReady"]=True
    except ValueError:
        pass
    return result


def bella_native_proof(root):
    """One bounded original English response; retain private actual audio."""
    checks=bella_preflight()
    if not checks["localDependenciesPresent"] or not checks["originalPilotReplayAvailable"]:
        raise RuntimeError("BELLA_NATIVE_PROOF_PREREQUISITES_MISSING")
    folder=Path(root).expanduser()
    if not folder.is_absolute():
        raise ValueError("PRIVATE_DATA_PATH_MUST_BE_ABSOLUTE")
    # Require an existing owner-only directory. Never silently relax permissions.
    if folder.is_symlink() or not folder.is_dir():
        raise ValueError("EXISTING_PRIVATE_DATA_DIRECTORY_REQUIRED")
    folder=folder.resolve()
    st=folder.stat()
    if st.st_uid!=os.getuid() or stat.S_IMODE(st.st_mode)&0o077:
        raise ValueError("OWNER_ONLY_DATA_DIRECTORY_REQUIRED")
    module=load_bella_pilot()
    review=module.review_fixture("callback")
    run=Path(tempfile.mkdtemp(prefix="bella-native-proof-",dir=folder))
    script=run/"script.txt"
    with script.open("x",encoding="utf8") as stream:
        os.chmod(script,0o600)
        stream.write(review["script"])
    env=os.environ.copy()
    env.update(OFFLINE_ENV)
    env["HF_HUB_DISABLE_TELEMETRY"]="1"
    started=time.monotonic_ns()
    try:
        subprocess.run([sys.executable,str(BELLA),str(script),str(run/"audio")],
                       env=env,capture_output=True,check=True,timeout=360)
    except (OSError,subprocess.SubprocessError):
        raise RuntimeError("BELLA_NATIVE_PROOF_HELD") from None
    finally:
        script.unlink(missing_ok=True)
    elapsed=(time.monotonic_ns()-started)//1000000
    studio_spec=importlib.util.spec_from_file_location("voice_foundry_proof_verifier",APP)
    studio=importlib.util.module_from_spec(studio_spec)
    studio_spec.loader.exec_module(studio)
    details=studio.verified_receipt(run/"audio",module.VOICE,review["script"])
    record={"schema":"evercraft.bella.owned-native-proof.v1",
            "voice":module.VOICE,"scenario":"callback","review_key":review["review_key"],
            "wav_sha256":module.sha(run/"audio/native.wav"),"mp3_sha256":module.sha(run/"audio/preview.mp3"),
            "duration_sec":details["durationSec"],"render_elapsed_ms":elapsed,
            "model_weights_digest_verified":False,"human_listening_approved":False,
            "live_conversation_verified":False,"release_authorized":False}
    with (run/"proof.json").open("x",encoding="utf8") as stream:
        os.chmod(stream.fileno(),0o600)
        json.dump(record,stream,indent=2)
    return {"status":"PRIVATE_NATIVE_AUDIO_PROOF_REVIEW_REQUIRED","directory":str(run),**record}


def launch(port,root):
    checks=inspect_environment()
    if not checks["localDependenciesPresent"]:
        raise RuntimeError("LOCAL_ENGINE_DEPENDENCIES_MISSING")
    if not APP.is_file():
        raise RuntimeError("OWNED_LOCAL_STUDIO_SCRIPT_NOT_FOUND")
    if not (1<=port<=65535):
        raise ValueError("INVALID_PORT")
    path=Path(root).expanduser()
    if not path.is_absolute():
        raise ValueError("PRIVATE_DATA_PATH_MUST_BE_ABSOLUTE")
    env=os.environ.copy()
    env.update(OFFLINE_ENV)
    args=[sys.executable,str(APP),"--host",HOST,"--port",str(port),
          "--data-dir",str(path)]
    # exec replaces operator launcher; no child daemon, no service changes.
    os.execvpe(sys.executable,args,env)


def main():
    p=argparse.ArgumentParser(description=__doc__)
    mode=p.add_mutually_exclusive_group(required=True)
    mode.add_argument("--check-only",action="store_true")
    mode.add_argument("--start",action="store_true")
    mode.add_argument("--bella-check-only",action="store_true")
    mode.add_argument("--bella-native-proof",action="store_true")
    p.add_argument("--port",type=int,default=8766)
    p.add_argument("--data-dir",
                   default=str(Path.home()/".local/share/evercraft/voice-foundry/reviews"))
    a=p.parse_args()
    if a.check_only:
        print(json.dumps(inspect_environment(),indent=2))
    elif a.bella_check_only:
        print(json.dumps(bella_preflight(),indent=2))
    elif a.bella_native_proof:
        print(json.dumps(bella_native_proof(a.data_dir),indent=2))
    else:
        launch(a.port,a.data_dir)


if __name__=="__main__":
    main()
