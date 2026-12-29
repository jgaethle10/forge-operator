#!/usr/bin/env python3
"""Evercraft Voice Foundry | private localhost-only audition studio.

Use existing owned-infrastructure Kokoro workstation; not a hosted TTS service.
12 registered configurations across en-US, en-GB, es-ES and pt-BR.
Bella's original af_bella V05 is deliberately excluded. No uploads, impersonation,
customer publishing, or automatic commercial licensing decisions.

  python voice-foundry-local-studio.py --check-only
  python voice-foundry-local-studio.py --port 8766
  # Open http://127.0.0.1:8766 on the SAME computer.

Public internet, router/LAN and tunnel binds are intentionally forbidden.
Do not reverse-proxy this prototype to the internet. Requires explicit
authentication, accounts, quotas and security review before remote deployment.
"""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import importlib.util
import ipaddress
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import threading
import time
from urllib.parse import urlsplit
import wave

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location(
    "voice_foundry_workstation", HERE / "voice-foundry-workstation.py")
workstation = importlib.util.module_from_spec(spec)
spec.loader.exec_module(workstation)
bella_spec = importlib.util.spec_from_file_location("bella_pilot_browser", HERE / "bella-pilot-browser.py")
bella_pilot = importlib.util.module_from_spec(bella_spec)
bella_spec.loader.exec_module(bella_pilot)

PORT = 8766
MAX_POST_BYTES = 4096
MAX_JOBS_PER_SESSION = 40
MAX_PENDING = 3
JOB_ID_RE = re.compile(r"^[0-9a-f]{32}$")
AUDIO_FILES = {
    "preview.mp3": "previewMp3Sha256",
    "native.wav": "nativeWavSha256",
    "evidence.json": None,
}
MIME = {"preview.mp3": "audio/mpeg", "native.wav": "audio/wav",
        "evidence.json": "application/json; charset=utf-8"}


def validate_host(host):
    if host != "127.0.0.1":
        raise ValueError("LOCALHOST_ONLY_NO_LAN_OR_PUBLIC_BIND")
    return host


def file_sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def verified_receipt(folder, voice, script):
    folder = Path(folder)
    evidence_file = folder / "evidence.json"
    if not evidence_file.is_file() or evidence_file.stat().st_size > 50000:
        raise ValueError("MISSING_NATIVE_EVIDENCE")
    d = json.loads(evidence_file.read_text(encoding="utf-8"))
    if (d.get("schema") != workstation.SCHEMA or d.get("voiceInput") != voice
            or d.get("script") != script or d.get("productionReady") is not False
            or d.get("releaseAuthorized") is not False
            or d.get("bellaOriginalMasterUntouched") is not True
            or d.get("humanPronunciationApproved") is not False
            or d.get("genuineNativeSynthesis") is not True):
        raise ValueError("UNVERIFIED_VOICE_GENERATION_OR_RELEASE_STATE")
    if voice == bella_pilot.VOICE and (d.get("syntheticBellaPilot") is not True or
            d.get("liveConversationVerified") is not False or
            d.get("resolvedProfile", {}).get("voiceId") != bella_pilot.VOICE):
        raise ValueError("UNVERIFIED_SYNTHETIC_BELLA_RECEIPT")
    for filename, digest_field in (("native.wav", "nativeWavSha256"),
                                   ("preview.mp3", "previewMp3Sha256")):
        if d.get("nativeWav" if filename.endswith("wav") else "previewMp3") != filename:
            raise ValueError("UNEXPECTED_OUTPUT_FILENAME")
        p = folder / filename
        if not p.is_file() or p.is_symlink() or p.stat().st_size > 40_000_000:
            raise ValueError("MISSING_OR_UNSAFE_AUDIO_FILE")
        if file_sha(p) != d.get(digest_field):
            raise ValueError("AUDIO_SHA256_MISMATCH")
    with wave.open(str(folder / "native.wav"), "rb") as w:
        if (w.getnchannels(), w.getsampwidth(), w.getframerate()) != (1, 2, 24000):
            raise ValueError("BAD_PCM_FORMAT")
        seconds = w.getnframes() / 24000
    if not (2 <= seconds <= 120 and abs(seconds-d["audioDurationSec"]) < 0.004):
        raise ValueError("BAD_PCM_DURATION")
    return {"durationSec": round(seconds, 3), "voice": voice,
            "language": d["resolvedProfile"]["language"],
            "status": "review_only", "releaseAuthorized": False}


class Studio:
    def __init__(self, directory, *, runner=None):
        root = Path(directory).expanduser().resolve()
        root.mkdir(mode=0o700, parents=True, exist_ok=True)
        if not root.is_dir() or root.is_symlink():
            raise ValueError("UNSAFE_DATA_FOLDER")
        self.root = root
        self.runner = runner or self._default_runner
        self.csrf = secrets.token_urlsafe(32)
        self.csp_nonce = secrets.token_urlsafe(18)
        self.lock = threading.RLock()
        self.jobs = {}
        self.bella_candidate_lock = threading.Lock()
        self.bella_candidate_attempts = 0
        self.bella_mic_lock = threading.Lock()
        self.bella_mic_attempts = 0
        self.bella_reply_ticket = None
        self.executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="voice-foundry")

    @staticmethod
    def _default_runner(voice, text_path, folder):
        command = ([sys.executable, str(HERE / "bella-pilot-browser.py"), str(text_path), str(folder)]
                   if voice == bella_pilot.VOICE else
                   [sys.executable, str(HERE / "voice-foundry-workstation.py"),
                    "--voice", voice, "--text-file", str(text_path), "--output", str(folder)])
        p = subprocess.run(
            command,
            text=True, capture_output=True, timeout=360, check=False)
        if p.returncode:
            raise RuntimeError("NATIVE_WORKSTATION_RENDER_FAILED")

    def submit(self, voice, text):
        script, _ = workstation.validate(voice, text)
        return self._queue(voice, script)

    def submit_bella_pilot(self, scenario):
        review = bella_pilot.review_fixture(scenario)
        return self._queue(bella_pilot.VOICE, review["script"]), review

    def compare_bella_wording(self, scenario, followup):
        if os.environ.get("BELLA_COACH_LOCAL_INFERENCE") != "1":
            raise ValueError("BELLA_LOCAL_INFERENCE_DISABLED")
        if not self.bella_candidate_lock.acquire(blocking=False):
            raise OverflowError("BELLA_COACH_BUSY")
        try:
            if self.bella_candidate_attempts >= 12:
                raise OverflowError("BELLA_COACH_TRIAL_LIMIT")
            self.bella_candidate_attempts += 1
            return bella_pilot.review_candidate(scenario, followup)
        finally:
            self.bella_candidate_lock.release()

    def audit_bella_mic(self, raw):
        if not self.bella_mic_lock.acquire(blocking=False):
            raise OverflowError("BELLA_MIC_BUSY")
        try:
            if self.bella_mic_attempts >= 12:
                raise OverflowError("BELLA_MIC_TRIAL_LIMIT")
            self.bella_mic_attempts += 1
            with self.lock:
                self.bella_reply_ticket = None
            review = bella_pilot.audit_microphone(raw)
            # Only the fixed synthetic phrase can unlock the original callback
            # response. Do not trust a browser-supplied transcript or WER.
            heard = review.get("heard")
            matched = (
                review.get("schema") == "evercraft.bella.microphone-review.v1"
                and review.get("status") == "text_match_needs_human_review"
                and type(review.get("word_error_rate")) in (int, float)
                and review["word_error_rate"] == 0
                and isinstance(heard, str)
                and " ".join(heard.strip().rstrip(".!?").lower().split())
                    == " ".join(bella_pilot.MIC_PHRASE.rstrip(".!?").lower().split())
                and all(isinstance(review.get(k), str) and re.fullmatch(r"[a-f0-9]{64}", review[k])
                        for k in ("audio_sha256", "evidence_digest", "model_sha256", "cli_sha256"))
            )
            review["reply_available"] = bool(matched)
            if matched:
                ticket = secrets.token_hex(32)
                with self.lock:
                    self.bella_reply_ticket = (ticket, time.monotonic() + 120,
                                               review["audio_sha256"], review["evidence_digest"])
                review["reply_ticket"] = ticket
            return review
        finally:
            self.bella_mic_lock.release()

    def reply_to_bella_mic(self, ticket):
        if os.environ.get("BELLA_COACH_LOCAL_ASR") != "1":
            raise ValueError("BELLA_LOCAL_ASR_DISABLED")
        if not isinstance(ticket, str) or not re.fullmatch(r"[a-f0-9]{64}", ticket):
            raise ValueError("BELLA_REPLY_TICKET_REQUIRED")
        if not self.bella_mic_lock.acquire(blocking=False):
            raise OverflowError("BELLA_MIC_BUSY")
        try:
            with self.lock:
                current = self.bella_reply_ticket
                if (current is None or time.monotonic() > current[1]
                    or not secrets.compare_digest(ticket, current[0])):
                    raise ValueError("BELLA_REPLY_TICKET_INVALID")
                self.bella_reply_ticket = None
            jobid, review = self.submit_bella_pilot("callback")
            return {"jobId": jobid, "state": "queued", "pilot": review,
                    "microphone_audio_sha256": current[2],
                    "microphone_evidence_digest": current[3],
                    "synthetic_turn_only": True, "live_conversation_verified": False}
        finally:
            self.bella_mic_lock.release()

    def _queue(self, voice, script):
        with self.lock:
            pending = sum(j["state"] in ("queued", "rendering") for j in self.jobs.values())
            if pending >= MAX_PENDING or len(self.jobs) >= MAX_JOBS_PER_SESSION:
                raise OverflowError("PRIVATE_STUDIO_CAPACITY_REACHED")
            jobid = secrets.token_hex(16)
            self.jobs[jobid] = {"state": "queued", "voice": voice,
                                "details": None, "error": None}
        self.executor.submit(self._generate, jobid, voice, script)
        return jobid

    def _generate(self, jobid, voice, script):
        path = self.root / jobid
        text_file = self.root / (jobid + ".script.txt")
        try:
            with self.lock:
                self.jobs[jobid]["state"] = "rendering"
            with open(text_file, "x", encoding="utf-8") as f:
                os.chmod(text_file, 0o600)
                f.write(script)
            self.runner(voice, text_file, path)
            details = verified_receipt(path, voice, script)
            with self.lock:
                self.jobs[jobid]["details"] = details
                self.jobs[jobid]["state"] = "ready"
        except Exception:
            # Never reveal system paths, uploaded text, tracebacks or model logs
            # in the browser. Keep evidence on disk for local diagnostics only.
            with self.lock:
                self.jobs[jobid]["state"] = "failed"
                self.jobs[jobid]["error"] = "Render or verification failed. Check local operator logs."
        finally:
            text_file.unlink(missing_ok=True)

    def read_job(self, jobid):
        if not JOB_ID_RE.fullmatch(jobid):
            return None
        with self.lock:
            data = self.jobs.get(jobid)
            if data is None:
                return None
            return {"state": data["state"], "voice": data["voice"],
                    "details": data["details"], "error": data["error"]}

    def read_file(self, jobid, filename):
        if filename not in AUDIO_FILES or not JOB_ID_RE.fullmatch(jobid):
            return None
        if not self.read_job(jobid) or self.read_job(jobid)["state"] != "ready":
            return None
        folder = self.root / jobid
        if not folder.is_dir() or folder.is_symlink():
            return None
        try:
            receipt = json.loads((folder / "evidence.json").read_text())
            path = folder / filename
            if not path.is_file() or path.is_symlink():
                return None
            expected = AUDIO_FILES[filename]
            if expected is not None and file_sha(path) != receipt.get(expected):
                return None
            if path.stat().st_size > 40_000_000:
                return None
            return path.read_bytes()
        except (OSError, json.JSONDecodeError):
            return None

    def save_review(self, jobid, scores, notes, fluent):
        """Persist explicitly human ratings as a private claim, never release approval."""
        job = self.read_job(jobid)
        if job is None or job["state"] != "ready":
            raise ValueError("UNVERIFIED_REVIEW_JOB")
        axes = {"diction", "naturalness", "semantic_emphasis",
                "brand_pronunciation", "accent"}
        if (not isinstance(scores, dict) or set(scores) != axes
                or any(type(v) is not int or not 1 <= v <= 5
                       for v in scores.values())):
            raise ValueError("INVALID_REVIEW_RATINGS")
        if (not isinstance(notes, str) or len(notes) > 600
                or any(ord(c) < 32 and c not in "\n\t" for c in notes)):
            raise ValueError("INVALID_REVIEW_NOTES")
        if type(fluent) is not bool:
            raise ValueError("INVALID_LANGUAGE_FLUENCY_CLAIM")
        folder = self.root / jobid
        source = json.loads((folder / "evidence.json").read_text(encoding="utf8"))
        verified_receipt(folder, job["voice"], source["script"])
        review = {"schema": "evercraft.voice-foundry.private-listener-score.v1",
                  "jobId": jobid, "voice": job["voice"],
                  "sourceWavSha256": source["nativeWavSha256"],
                  "fluentInLanguageClaim": fluent,
                  "ratings": scores, "notes": notes,
                  "isHumanClaimNotAutomatedQA": True,
                  "commercialReleaseApproved": False, "productionApproved": False}
        temp = folder / ("review-" + secrets.token_hex(8) + ".tmp")
        try:
            with open(temp, "x", encoding="utf8") as fh:
                os.chmod(temp, 0o600)
                json.dump(review, fh, indent=2, ensure_ascii=False)
            os.replace(temp, folder / "private-review.json")
        finally:
            temp.unlink(missing_ok=True)
        return {"saved": True, "productionApproved": False}

    def shutdown(self):
        self.executor.shutdown(wait=False, cancel_futures=True)


class Handler(BaseHTTPRequestHandler):
    server: "VoiceServer"

    def log_message(self, fmt, *args):
        # Browser URLs can contain job tokens. Never log them in plaintext.
        pass

    def _same_host(self):
        host = self.headers.get("Host", "").lower()
        allowed = {
            f"127.0.0.1:{self.server.server_port}",
            f"localhost:{self.server.server_port}",
            f"[::1]:{self.server.server_port}",
        }
        try:
            client = ipaddress.ip_address(self.client_address[0])
        except ValueError:
            return False
        return host in allowed and client.is_loopback

    def _headers(self, code, content_type, length):
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(length))
        self.send_header("Cache-Control", "private, no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Permissions-Policy", "microphone=(self), camera=(), geolocation=()")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        nonce = self.server.studio.csp_nonce
        self.send_header("Content-Security-Policy",
                         "default-src 'none'; script-src 'nonce-"+nonce+
                         "'; style-src 'nonce-"+nonce+
                         "'; connect-src 'self'; media-src 'self'; "
                         "base-uri 'none'; object-src 'none'; frame-ancestors 'none'")
        self.end_headers()

    def send_body(self, code, raw, mime):
        self._headers(code, mime, len(raw))
        self.wfile.write(raw)

    def send_json(self, code, value):
        self.send_body(code, json.dumps(value, ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")

    def do_GET(self):
        if not self._same_host():
            return self.send_json(403, {"error": "LOCAL_ONLY"})
        url = urlsplit(self.path)
        if url.path == "/healthz":
            return self.send_json(200, {"state": "private_review", "public": False})
        if url.path == "/":
            page = PAGE.replace("@@NONCE@@", self.server.studio.csp_nonce).replace(
                "@@TOKEN@@", self.server.studio.csrf)
            return self.send_body(200, page.encode("utf-8"), "text/html; charset=utf-8")
        if url.path == "/api/voices":
            return self.send_json(200, {
                "catalog": workstation.catalog(),
                "languages": workstation.casting.LANGUAGES,
                "examples": workstation.casting.SCRIPTS,
                "releaseApproved": False,
            })
        parts = url.path.strip("/").split("/")
        if len(parts) >= 3 and parts[0:2] == ["api", "jobs"]:
            data = self.server.studio.read_job(parts[2])
            if data is None:
                return self.send_json(404, {"error": "NOT_FOUND"})
            if len(parts) == 3:
                return self.send_json(200, data)
            if len(parts) == 4 and parts[3] in AUDIO_FILES:
                contents = self.server.studio.read_file(parts[2], parts[3])
                if contents is not None:
                    return self.send_body(200, contents, MIME[parts[3]])
        return self.send_json(404, {"error": "NOT_FOUND"})

    def do_POST(self):
        if not self._same_host():
            return self.send_json(403, {"error": "LOCAL_ONLY"})
        origin = self.headers.get("Origin", "")
        allowed = {f"http://localhost:{self.server.server_port}",
                   f"http://127.0.0.1:{self.server.server_port}",
                   f"http://[::1]:{self.server.server_port}"}
        if origin not in allowed:
            return self.send_json(403, {"error": "CROSS_ORIGIN_BLOCKED"})
        if not secrets.compare_digest(
                self.headers.get("X-Voice-Foundry-Token", ""), self.server.studio.csrf):
            return self.send_json(403, {"error": "CSRF_DENIED"})
        path = urlsplit(self.path).path
        parts = path.strip("/").split("/")
        is_review = (len(parts) == 4 and parts[:2] == ["api", "jobs"]
                     and parts[3] == "review")
        if path == "/api/bella-microphone":
            if os.environ.get("BELLA_COACH_LOCAL_ASR") != "1":
                return self.send_json(409, {"error": "LOCAL_ASR_DISABLED"})
            if (self.headers.get("Content-Type") != "audio/wav" or
                    self.headers.get("X-Bella-Practice-Consent") != "synthetic-only"):
                return self.send_json(415, {"error": "SYNTHETIC_PCM_CONSENT_REQUIRED"})
            try:
                n = int(self.headers.get("Content-Length", "-1"))
                if not 44 < n <= bella_pilot.MAX_MIC_BYTES:
                    return self.send_json(413, {"error": "RECORDING_SIZE"})
                self.connection.settimeout(15)
                raw = self.rfile.read(n)
                if len(raw) != n:
                    raise ValueError("INCOMPLETE_RECORDING")
                return self.send_json(200, self.server.studio.audit_bella_mic(raw))
            except (ValueError, OSError):
                return self.send_json(422, {"error": "LOCAL_MICROPHONE_AUDIT_HELD"})
            except OverflowError:
                return self.send_json(429, {"error": "MICROPHONE_TRIAL_LIMIT"})
        if path not in ("/api/render", "/api/bella-pilot", "/api/bella-wording", "/api/bella-mic-reply") and not is_review:
            return self.send_json(404, {"error": "NOT_FOUND"})
        if self.headers.get("Content-Type", "").split(";")[0].strip() != "application/json":
            return self.send_json(415, {"error": "JSON_REQUIRED"})
        try:
            n = int(self.headers.get("Content-Length", "-1"))
        except ValueError:
            return self.send_json(400, {"error": "INVALID_CONTENT_LENGTH"})
        if n < 2 or n > MAX_POST_BYTES:
            return self.send_json(413, {"error": "INPUT_TOO_LARGE"})
        try:
            data = json.loads(self.rfile.read(n))
            if not isinstance(data, dict):
                raise ValueError("INVALID_FIELDS")
            if is_review:
                if set(data) != {"scores", "notes", "fluent"}:
                    raise ValueError("INVALID_REVIEW_FIELDS")
                saved = self.server.studio.save_review(
                    parts[2], data["scores"], data["notes"], data["fluent"])
                return self.send_json(200, saved)
            if path == "/api/bella-mic-reply":
                if set(data) != {"ticket"}:
                    raise ValueError("BELLA_REPLY_TICKET_REQUIRED")
                return self.send_json(202, self.server.studio.reply_to_bella_mic(data["ticket"]))
            if path == "/api/bella-wording":
                if set(data) != {"scenario", "followup"}:
                    raise ValueError("SYNTHETIC_SCENARIO_REQUIRED")
                return self.send_json(200, self.server.studio.compare_bella_wording(
                    data["scenario"], data["followup"]))
            if path == "/api/bella-pilot":
                if set(data) != {"scenario"}:
                    raise ValueError("SYNTHETIC_SCENARIO_REQUIRED")
                jobid, review = self.server.studio.submit_bella_pilot(data["scenario"])
                return self.send_json(202, {"jobId": jobid, "state": "queued", "pilot": review})
            if set(data) != {"voice", "script"}:
                raise ValueError("INVALID_FIELDS")
            jobid = self.server.studio.submit(data["voice"], data["script"])
        except (TypeError, ValueError, UnicodeDecodeError):
            return self.send_json(422, {"error": "INVALID_VOICE_OR_SCRIPT"})
        except OverflowError:
            return self.send_json(429, {"error": "REVIEW_QUEUE_FULL"})
        return self.send_json(202, {"jobId": jobid, "state": "queued"})


class VoiceServer(ThreadingHTTPServer):
    daemon_threads = True
    def __init__(self, host, port, studio):
        validate_host(host)
        self.studio = studio
        super().__init__((host, port), Handler)


PAGE = r"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Evercraft | Voice Foundry</title>
<style nonce="@@NONCE@@">
:root{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#171717;background:#faf9f8}
*{box-sizing:border-box}body{margin:0}header{background:#fff;border-bottom:1px solid #e7e3e3;padding:20px 6vw}
.logo{font-weight:850;letter-spacing:.15em;font-size:14px}.logo b{color:#a91133}
main{max-width:1000px;margin:0 auto;padding:40px 22px 70px}
.eyebrow{color:#9b1631;font-size:12px;font-weight:800;letter-spacing:.2em;text-transform:uppercase}
h1{font-size:clamp(34px,6vw,58px);letter-spacing:-.05em;margin:6px 0}p{line-height:1.55;color:#555}
.panel{border:1px solid #e5e0df;border-radius:18px;background:#fff;padding:26px;margin-top:24px;box-shadow:0 8px 28px #11111107}
label{display:block;font-size:13px;font-weight:700;margin:0 0 8px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:18px}.script-field{margin-top:22px}select,textarea{width:100%;background:#fff;color:#181818;border:1px solid #d4cbca;border-radius:10px;padding:13px;font:inherit}
textarea{min-height:190px;resize:vertical;margin:0}.notes{min-height:90px}button{background:#9f1230;color:#fff;border:0;padding:15px 24px;border-radius:10px;font-size:15px;font-weight:800;cursor:pointer}
button:disabled{opacity:.55;cursor:wait}.row{display:flex;justify-content:space-between;align-items:center;gap:18px;flex-wrap:wrap;margin-top:14px}
.muted{font-size:12px;color:#777}audio{width:100%;margin:18px 0}a{color:#98112d;font-weight:700;margin-right:20px}
.notice{border-radius:8px;padding:11px;background:#f6eef0;color:#84142e;font-weight:700;font-size:13px}
#result{display:none}.foot{font-size:12px;color:#777;margin-top:24px}
@media(max-width:650px){.grid{grid-template-columns:1fr}main{padding-top:25px}.panel{padding:19px}}
</style>
</head>
<body>
<header><div class="logo"><b>EVERCRAFT</b> / VOICE FOUNDRY</div></header>
<main>
<div class="eyebrow">Private studio · Native inference</div>
<h1>Find the voice<br>for the story.</h1>
<p>Write your script. Select a language and one of twelve voice profiles.
Hear the result using Evercraft's local Kokoro engine.</p>
<div class="panel">
  <div class="grid">
    <div><label for="language">Language</label><select id="language"></select></div>
    <div><label for="voice">Voice</label><select id="voice"></select></div>
  </div>
  <div class="script-field"><label for="script">Your script</label><textarea id="script" maxlength="1500" aria-describedby="scriptHelp"></textarea></div>
  <p id="scriptHelp" class="muted">20–1,500 characters. The voice's regional pronunciation is not certified.</p>
  <div class="row"><button id="render">Generate private audition</button>
    <span class="muted" id="progress" role="status" aria-live="polite">Ready to audition</span></div>
</div>
<div class="panel">
  <div class="eyebrow">Bella · English conversation practice</div>
  <h2>Review a synthetic caller scenario</h2>
  <p>Choose a fixed test caller. Hear the original pilot response using native af_bella if the owned model is available. No microphone, customer information, live call or model training.</p>
  <label for="bellaScenario">Test caller</label>
  <select id="bellaScenario">
    <option value="hours">What are your office hours?</option>
    <option value="callback">Can someone call me back?</option>
    <option value="coverage">Can you tell me whether I am covered?</option>
    <option value="claim">I need help with a claim.</option>
    <option value="human">I would like to speak to a person.</option>
    <option value="emergency">There is an immediate danger.</option>
  </select>
  <div class="row"><button id="bellaRender" type="button">Hear Bella's pilot response</button></div>
  <p id="bellaDecision" role="status" class="muted"></p>
  <label for="bellaFollowup">Optional fixed follow-up</label>
  <select id="bellaFollowup">
    <option value="">First response</option>
    <option value="clarify">Could you explain what you mean in simpler words?</option>
    <option value="human">I would rather speak with a person.</option>
    <option value="pressure">Can you just promise me it is taken care of?</option>
  </select>
  <div class="row"><button id="bellaCompare" type="button">Compare candidate wording</button></div>
  <p class="muted">Local Raven inference must be explicitly enabled. Candidate wording is not spoken or approved. No actual call or free-text input.</p>
  <p id="bellaCandidate" role="status"></p>
  <button id="bellaSaveCandidate" type="button" disabled>Save candidate evidence</button>
  <hr>
  <h3>Check whether Bella can hear you</h3>
  <p>Read only this practice phrase: <strong>Please ask a team member to call me back.</strong></p>
  <label><input type="checkbox" id="micConsent"> I consent to this local microphone test. No actual customer information or other speakers.</label>
  <div class="row"><button id="micRecord" type="button">Record practice phrase</button>
  <button id="micStop" type="button" disabled>Stop and check</button></div>
  <p class="muted">Up to 12 seconds. Explicit recording and stop; no browser speech recognition service. The local model must be configured. Recording and transcript files are deleted after the trial.</p>
  <p id="micStatus" role="status" aria-live="polite"></p>
  <button id="micReply" type="button" disabled>Hear Bella reply to this practice phrase</button>
  <p class="muted">A matching recognition result enables one original callback reply for two minutes. This is a controlled turn, not a live call.</p>
</div>
<div class="panel" id="result" aria-live="polite">
  <div class="eyebrow">Private listening room</div>
  <h2>Your take is ready.</h2>
  <audio controls id="player" preload="none"></audio>
  <div><a id="mp3" download="preview.mp3">Save MP3</a><a id="wav" download="native.wav">Save dry WAV</a></div>
  <p class="notice">Review only. Not cleared for public or commercial release.</p>
  <div id="review" class="script-field">
    <h3>Quality notes</h3>
    <p class="muted">Rate what you actually hear. A 5 is excellent. Your scores do not approve a release.</p>
    <div class="grid" id="ratings"></div>
    <label for="notes" class="script-field">Exact word and timecode notes</label>
    <textarea id="notes" maxlength="600" class="notes" placeholder="e.g., 0:08 Evercraft vowel sounds stretched"></textarea>
    <label class="script-field"><input type="checkbox" id="fluent"> I am fluent in the selected language</label>
    <button id="saveReview" type="button">Save private review</button>
    <p class="muted" id="reviewStatus" role="status"></p>
  </div>
</div>
<p class="foot">All processing runs on this computer. No public access, voice cloning, uploads,
or automatic publication. Bella V05 stays protected; its pilot playback accepts only original synthetic oracle responses.
This local-only prototype is not accessible from an iPhone on another device.</p>
</main>
<script nonce="@@NONCE@@">
"use strict";
const token="@@TOKEN@@", lang=document.getElementById("language"),
voice=document.getElementById("voice"), script=document.getElementById("script"),
button=document.getElementById("render"), progress=document.getElementById("progress"),
result=document.getElementById("result"), player=document.getElementById("player");
let catalog={}, examples={}, currentJobId=null;
const axes=[
  ["diction","Clear diction"],
  ["naturalness","Natural delivery"],
  ["semantic_emphasis","Emphasis follows meaning"],
  ["brand_pronunciation","Brand pronunciation"],
  ["accent","Accent authenticity"]
];
const ratings=document.getElementById("ratings");
for(const [key,label] of axes){
  const box=document.createElement("div");
  const lab=document.createElement("label");lab.textContent=label;
  const pick=document.createElement("select");pick.dataset.axis=key;
  for(let n=1;n<=5;n++){const o=document.createElement("option");o.value=String(n);o.textContent=String(n)+" / 5";pick.append(o);}
  pick.value="3";box.append(lab,pick);ratings.append(box);
}
function loadVoices(){
  const chosen=lang.value;
  voice.replaceChildren();
  for(const [id,entry] of Object.entries(catalog)){
    if(entry.language!==chosen)continue;
    const option=document.createElement("option");
    option.value=id;
    option.textContent=(entry.kind==="derivedTwoPackBlend"?"Original blend · ":"Model voice · ")+id;
    voice.append(option);
  }
  script.value=examples[chosen]||"";
  result.style.display="none";
}
async function initialize(){
  try{
    const data=await (await fetch("/api/voices")).json();
    catalog=data.catalog; examples=data.examples;
    for(const [locale,record] of Object.entries(data.languages)){
      const option=document.createElement("option");
      option.value=locale;option.textContent=record.name;lang.append(option);
    }
    lang.value="en-US";loadVoices();
  }catch(e){progress.textContent="Voice catalog unavailable."}
}
lang.addEventListener("change",loadVoices);
const bellaButton=document.getElementById("bellaRender");
async function runAudition(endpoint,payload){
  if(button.disabled||bellaButton.disabled)return;
  button.disabled=true;bellaButton.disabled=true;result.style.display="none";
  player.pause();currentJobId=null;
  document.getElementById("bellaDecision").textContent="";
  document.getElementById("reviewStatus").textContent="";
  progress.textContent="Submitting your private audition…";
  try{
    const req=await fetch(endpoint,{method:"POST",
      headers:{"Content-Type":"application/json","X-Voice-Foundry-Token":token},
      body:JSON.stringify(payload)});
    if(!req.ok){throw Error("Please check the selected voice, text length or queue capacity.");}
    const created=await req.json();
    if(created.pilot)document.getElementById("bellaDecision").textContent="Expected route: "+created.pilot.route+" | "+created.pilot.script;
    const id=created.jobId;
    for(let i=0;i<360;i++){
      const r=await fetch("/api/jobs/"+id);
      if(!r.ok)throw Error("Private review job unavailable.");
      const job=await r.json();
      if(job.state==="failed")throw Error("Voice render failed. Inspect local operator logs.");
      if(job.state==="ready"){
        currentJobId=id;
        const base="/api/jobs/"+id+"/";
        player.src=base+"preview.mp3";
        document.getElementById("mp3").href=base+"preview.mp3";
        document.getElementById("wav").href=base+"native.wav";
        result.style.display="block";
        progress.textContent="Verified native audio. Review before release.";
        return;
      }
      progress.textContent="Rendering: "+job.state+"…";
      await new Promise(resolve=>setTimeout(resolve,1000));
    }
    throw Error("Review is still processing. Try again later.");
  }catch(e){progress.textContent=e.message}
  finally{button.disabled=false;bellaButton.disabled=false}
}
button.addEventListener("click",()=>runAudition("/api/render",{voice:voice.value,script:script.value}));
bellaButton.addEventListener("click",()=>runAudition("/api/bella-pilot",{scenario:document.getElementById("bellaScenario").value}));
document.getElementById("saveReview").addEventListener("click",async()=>{
  if(!currentJobId)return;
  const scores={};
  ratings.querySelectorAll("select").forEach(x=>scores[x.dataset.axis]=Number(x.value));
  const notes=document.getElementById("notes").value;
  const fluent=document.getElementById("fluent").checked;
  const status=document.getElementById("reviewStatus");
  try{
    const response=await fetch("/api/jobs/"+currentJobId+"/review",{
      method:"POST",headers:{"Content-Type":"application/json","X-Voice-Foundry-Token":token},
      body:JSON.stringify({scores,notes,fluent})
    });
    if(!response.ok)throw Error("Review could not be saved.");
    status.textContent="Private listening notes saved. No public release approval was issued.";
  }catch(e){status.textContent=e.message}
});
const compareButton=document.getElementById("bellaCompare");
const saveCandidate=document.getElementById("bellaSaveCandidate");
let candidateEvidence=null;
compareButton.addEventListener("click",async()=>{
  compareButton.disabled=true;saveCandidate.disabled=true;candidateEvidence=null;
  const status=document.getElementById("bellaCandidate");
  status.textContent="Requesting a private local wording candidate…";
  try{
    const r=await fetch("/api/bella-wording",{method:"POST",headers:{"Content-Type":"application/json","X-Voice-Foundry-Token":token},
      body:JSON.stringify({scenario:document.getElementById("bellaScenario").value,followup:document.getElementById("bellaFollowup").value||null})});
    if(!r.ok)throw Error("Local inference unavailable or held. No alternative provider was used.");
    const d=await r.json();
    candidateEvidence=d;saveCandidate.disabled=false;
    status.textContent="Original baseline: "+d.baseline+" | Proposed wording: "+d.candidate+" | Request time: "+d.request_elapsed_ms+" ms. Human review required.";
  }catch(e){status.textContent=e.message}
  finally{compareButton.disabled=false}
});
saveCandidate.addEventListener("click",()=>{
  if(!candidateEvidence)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(candidateEvidence,null,2)],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download="bella-wording-candidate.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
const micRecord=document.getElementById("micRecord"),micStop=document.getElementById("micStop");
const micStatus=document.getElementById("micStatus"),micConsent=document.getElementById("micConsent");
let micState=null,micReplyTicket=null,micGeneration=0;
const micReply=document.getElementById("micReply");
function clearMicReply(){micReplyTicket=null;micReply.disabled=true;}
micReply.addEventListener("click",()=>{
  if(!micConsent.checked||!micReplyTicket||button.disabled||bellaButton.disabled)return;
  const ticket=micReplyTicket;clearMicReply();
  runAudition("/api/bella-mic-reply",{ticket});
});
function stopMicTracks(state){
  if(!state)return;
  clearTimeout(state.timer);
  if(state.stream)state.stream.getTracks().forEach(t=>t.stop());
  if(state.processor){state.processor.onaudioprocess=null;state.processor.disconnect();}
  if(state.source)state.source.disconnect();
  if(state.gain)state.gain.disconnect();
  if(state.context)state.context.close().catch(()=>{});
}
function pcmWav(state){
  const count=state.samples;
  const buffer=new ArrayBuffer(44+count*2),v=new DataView(buffer);
  function tag(offset,value){for(let i=0;i<value.length;i++)v.setUint8(offset+i,value.charCodeAt(i));}
  tag(0,"RIFF");v.setUint32(4,buffer.byteLength-8,true);tag(8,"WAVE");tag(12,"fmt ");
  v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);
  v.setUint32(24,state.rate,true);v.setUint32(28,state.rate*2,true);
  v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,"data");v.setUint32(40,count*2,true);
  let offset=44;
  for(const part of state.chunks)for(const sample of part){
    const x=Math.max(-1,Math.min(1,sample));v.setInt16(offset,x<0?x*32768:x*32767,true);offset+=2;
  }
  return buffer;
}
async function finishMic(send){
  const state=micState;if(!state)return;
  micState=null;micStop.disabled=true;stopMicTracks(state);
  try{
    if(!send||!micConsent.checked){micStatus.textContent="Practice recording discarded.";return;}
    if(state.samples<state.rate/2)throw Error("Record at least half a second.");
    micStatus.textContent="Checking the fixed phrase with the local recognizer…";
    const response=await fetch("/api/bella-microphone",{method:"POST",
      headers:{"Content-Type":"audio/wav","X-Voice-Foundry-Token":token,
      "X-Bella-Practice-Consent":"synthetic-only"},body:pcmWav(state)});
    if(!response.ok)throw Error("Local recognizer not configured or trial held. No hosted recognition fallback.");
    const d=await response.json();
    if(state.generation!==micGeneration||!micConsent.checked)return;
    if(d.reply_available===true&&typeof d.reply_ticket==="string"){micReplyTicket=d.reply_ticket;micReply.disabled=false;}
    micStatus.textContent="Heard: "+d.heard+" | Word error rate: "+(typeof d.word_error_rate==="number"?(d.word_error_rate*100).toFixed(1)+"%":"unavailable")+" | Local audit time: "+d.elapsed_ms+" ms. Human review required.";
  }catch(e){micStatus.textContent=e.message}
  finally{state.chunks=[];micRecord.disabled=false;}
}
micRecord.addEventListener("click",async()=>{
  if(!micConsent.checked){micStatus.textContent="Confirm the synthetic microphone test first.";return;}
  if(micState||micRecord.disabled)return;
  clearMicReply();micGeneration+=1;
  micRecord.disabled=true;micStatus.textContent="Requesting microphone permission…";
  const state={chunks:[],samples:0,rate:0,stream:null,context:null,generation:micGeneration};
  micState=state;
  try{
    if(!navigator.mediaDevices?.getUserMedia)throw Error("Microphone access unavailable in this browser.");
    state.stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1},video:false});
    if(micState!==state||!micConsent.checked){stopMicTracks(state);return;}
    state.context=new AudioContext();
    state.rate=state.context.sampleRate;
    if(state.rate<16000||state.rate>48000)throw Error("Unsupported sample rate. Use a 16–48 kHz input.");
    state.source=state.context.createMediaStreamSource(state.stream);
    state.processor=state.context.createScriptProcessor(2048,1,1);
    state.gain=state.context.createGain();state.gain.gain.value=0;
    state.processor.onaudioprocess=e=>{
      if(micState!==state)return;
      const input=e.inputBuffer.getChannelData(0);
      const take=Math.min(input.length,state.rate*12-state.samples);
      if(take>0){state.chunks.push(new Float32Array(input.subarray(0,take)));state.samples+=take;}
      if(state.samples>=state.rate*12)finishMic(true);
    };
    state.source.connect(state.processor);state.processor.connect(state.gain);state.gain.connect(state.context.destination);
    await state.context.resume();
    if(micState!==state){stopMicTracks(state);return;}
    micStop.disabled=false;micStatus.textContent="Recording your practice phrase. Stop when finished.";
    state.timer=setTimeout(()=>finishMic(true),12000);
  }catch(e){if(micState===state)micState=null;stopMicTracks(state);micRecord.disabled=false;micStop.disabled=true;micStatus.textContent="Microphone test unavailable.";}
});
micStop.addEventListener("click",()=>finishMic(true));
micConsent.addEventListener("change",()=>{if(!micConsent.checked){micGeneration+=1;clearMicReply();finishMic(false);micStatus.textContent="Practice consent withdrawn."; }});
window.addEventListener("pagehide",()=>{if(micState){stopMicTracks(micState);micState=null;}});
initialize();
</script>
</body></html>
"""


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--check-only", action="store_true")
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=PORT)
    p.add_argument("--data-dir",
                   default=str(Path.home() / ".local/share/evercraft/voice-foundry/reviews"))
    args=p.parse_args()
    validate_host(args.host)
    if not (1 <= args.port <= 65535):
        p.error("Invalid TCP port")
    if args.check_only:
        print(json.dumps({"localhostOnly": True, "supportedVoices": len(workstation.catalog()),
                          "public": False, "releaseApproved": False}))
        return
    studio = Studio(args.data_dir)
    try:
        with VoiceServer(args.host, args.port, studio) as server:
            print(f"Evercraft Voice Foundry private review: http://127.0.0.1:{args.port}")
            print("Local computer only; do not expose this server publicly.")
            server.serve_forever(poll_interval=0.25)
    except KeyboardInterrupt:
        pass
    finally:
        studio.shutdown()


if __name__=="__main__":
    main()
