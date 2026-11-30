#!/usr/bin/env bash
# Owner-local deployment of the browser-only Decision Lab. No external runtime.
set -Eeuo pipefail
umask 077
[[ "$(id -u)" != 0 ]] || { echo "HOLD: run as owner, not root"; exit 1; }
SRC="$(cd "$(dirname "$0")" && pwd)"
ROOT="$HOME/.local/share/evercraft/systemia-internal-ops"
UDIR="$HOME/.config/systemd/user"
UNIT=evercraft-systemia-internal-ops.service
PORT=18757
command -v curl >/dev/null
test -x /usr/bin/python3
test -s "$SRC/index.html"
systemctl --user show-environment >/dev/null
mkdir -p "$ROOT" "$UDIR"
[[ ! -L "$ROOT" && ! -L "$UDIR" && -O "$ROOT" && -O "$UDIR" ]]
chmod 700 "$ROOT"
STAGE="$(mktemp -d "$ROOT/.stage.XXXXXXXX")"
trap 'rm -rf -- "$STAGE"' EXIT
install -m 600 "$SRC/index.html" "$STAGE/index.html"
cat > "$STAGE/serve.py" <<'PY'
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import hashlib

PORT = 18757
BODY = Path(__file__).with_name("index.html").read_bytes()
DIGEST = hashlib.sha256(BODY).hexdigest().encode()

class Handler(BaseHTTPRequestHandler):
    def respond(self, head=False):
        if self.headers.get("Host") not in {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}:
            self.send_error(403)
            return
        if self.path in ("/", "/index.html"):
            body, kind = BODY, "text/html; charset=utf-8"
        elif self.path == "/healthz":
            body, kind = DIGEST + b"\n", "text/plain; charset=utf-8"
        else:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; img-src data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
        self.end_headers()
        if not head:
            self.wfile.write(body)
    def do_GET(self):
        self.respond()
    def do_HEAD(self):
        self.respond(True)
    def log_message(self, *args):
        pass

if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
PY
cat > "$STAGE/$UNIT" <<'UNITFILE'
[Unit]
Description=Evercraft Systemia Internal Ops private Decision Lab
[Service]
Type=simple
ExecStart=/usr/bin/python3 -I %h/.local/share/evercraft/systemia-internal-ops/app/serve.py
Restart=on-failure
RestartSec=3
UMask=0077
NoNewPrivileges=yes
[Install]
WantedBy=default.target
UNITFILE
EXPECTED="$(sha256sum "$STAGE/index.html" | cut -d ' ' -f1)"
# Never replace a different release or service definition implicitly.
if [[ -e "$ROOT/app" || -L "$ROOT/app" ]]; then
  [[ -d "$ROOT/app" && ! -L "$ROOT/app" && -O "$ROOT/app" ]]
  for f in index.html serve.py; do
    [[ -f "$ROOT/app/$f" && ! -L "$ROOT/app/$f" ]] && cmp -s "$STAGE/$f" "$ROOT/app/$f" || { echo "HOLD: existing release differs"; exit 1; }
  done
fi
if [[ -e "$UDIR/$UNIT" || -L "$UDIR/$UNIT" ]]; then
  [[ -f "$UDIR/$UNIT" && ! -L "$UDIR/$UNIT" ]] && cmp -s "$STAGE/$UNIT" "$UDIR/$UNIT" || { echo "HOLD: existing service differs"; exit 1; }
else
  [[ "$(systemctl --user show "$UNIT" -p LoadState --value 2>/dev/null || true)" == not-found ]] || { echo "HOLD: unexpected unit state"; exit 1; }
fi
if ! systemctl --user is-active --quiet "$UNIT"; then
  /usr/bin/python3 - "$PORT" <<'PY'
import socket, sys
with socket.socket() as s:
    s.bind(("127.0.0.1", int(sys.argv[1])))
PY
fi
if [[ ! -d "$ROOT/app" ]]; then
  mkdir -m 700 "$STAGE/app"
  mv "$STAGE/index.html" "$STAGE/serve.py" "$STAGE/app/"
  mv -T --no-clobber "$STAGE/app" "$ROOT/app"
  test ! -d "$STAGE/app"
fi
if [[ ! -e "$UDIR/$UNIT" ]]; then
  (set -o noclobber; cat "$STAGE/$UNIT" > "$UDIR/$UNIT")
fi
systemctl --user daemon-reload
systemctl --user start "$UNIT"
URL="http://127.0.0.1:$PORT"
actual=""
for attempt in {1..15}; do
  actual="$(curl --noproxy '*' -fsS --max-time 2 "$URL/healthz" 2>/dev/null || true)"
  [[ "$actual" == "$EXPECTED" ]] && break
  sleep 1
done
[[ "$actual" == "$EXPECTED" ]] || { echo "HOLD: health digest mismatch"; exit 1; }
[[ "$(curl --noproxy '*' -fsS --max-time 5 "$URL/" | sha256sum | cut -d ' ' -f1)" == "$EXPECTED" ]]
systemctl --user is-active --quiet "$UNIT"
systemctl --user enable "$UNIT"
echo "DECISION_LAB_HTTP=PASS"
echo "SHA256=$EXPECTED"
echo "URL=$URL/"
echo "PUBLIC_ROUTE=NOT_CONFIGURED"
echo "SYSTEMIA_RECEIPTS=NOT_CONNECTED"
echo "KAIDANCE_HEARTBEAT=UNCHANGED"
echo "PERSISTENCE=BROWSER_LOCAL"
