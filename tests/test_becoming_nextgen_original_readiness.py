import importlib.util
import json
import os
from pathlib import Path
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from datetime import datetime, timezone

SOURCE = Path(__file__).resolve().parents[1] / "systemia/compute/becoming-nextgen-original-readiness.py"
spec = importlib.util.spec_from_file_location("original_readiness", SOURCE)
readiness = importlib.util.module_from_spec(spec)
spec.loader.exec_module(readiness)

PIN = "12a70de4a149a33ab67169fa4fec2c3f80f87067"

class ProbeHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path != "/v1/health":
            self.send_error(404)
            return
        payload = json.dumps({
            "ok":self.server.ready,
            "runtime":"Evercraft Compute",
            "node_id":self.server.node_id,
        }).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)
    def log_message(self, *args):
        pass

class OriginalReadinessTest(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        (self.root/"compute").mkdir(mode=0o700)
        self.server=ThreadingHTTPServer(("127.0.0.1",0),ProbeHandler)
        self.server.ready=True
        self.server.node_id="fixture-node"
        self.thread=threading.Thread(target=self.server.serve_forever,daemon=True)
        self.thread.start()
        self.addCleanup(self.close_server)
        self.seed_file=self.root/"compute/nodeseed-receipt.json"
        self.organism_file=self.root/"local-organism-receipt.json"
        self.started=time.time()
        self.seed={
            "node_id":"fixture-node",
            "endpoint":f"http://127.0.0.1:{self.server.server_port}",
            "started_at":datetime.now(timezone.utc).isoformat(),
        }
        self.organism={"release_ref":PIN}
        self.write_receipts()

    def close_server(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=4)

    def write_receipts(self):
        self.seed_file.write_text(json.dumps(self.seed))
        self.organism_file.write_text(json.dumps(self.organism))
        os.chmod(self.seed_file,0o600)
        os.chmod(self.organism_file,0o600)

    def test_direct_loopback_and_release_identity(self):
        before=self.seed_file.read_bytes()
        self.assertTrue(readiness.inspect(self.root,PIN,self.started-1))
        self.assertEqual(self.seed_file.read_bytes(),before)

    def test_stale_receipt_refused(self):
        with self.assertRaisesRegex(ValueError,"stale_seed_receipt"):
            readiness.inspect(self.root,PIN,self.started+20)

    def test_wrong_release_refused(self):
        self.organism["release_ref"]="0"*40
        self.write_receipts()
        with self.assertRaisesRegex(ValueError,"original_release_receipt_mismatch"):
            readiness.inspect(self.root,PIN,self.started-1)

    def test_public_endpoint_refused_before_network(self):
        self.seed["endpoint"]="http://example.com:8000"
        self.write_receipts()
        with self.assertRaisesRegex(ValueError,"not_strict_loopback_endpoint"):
            readiness.inspect(self.root,PIN,self.started-1)

    def test_wrong_node_id_refused(self):
        self.server.node_id="not-fixture-node"
        with self.assertRaisesRegex(ValueError,"node_health_identity_or_runtime_mismatch"):
            readiness.inspect(self.root,PIN,self.started-1)

    def test_unhealthy_node_refused(self):
        self.server.ready=False
        with self.assertRaisesRegex(ValueError,"node_health_identity_or_runtime_mismatch"):
            readiness.inspect(self.root,PIN,self.started-1)

    def test_unsafe_symlink_refused(self):
        fake=self.root/"fake.json"
        fake.write_text(json.dumps(self.seed))
        self.seed_file.unlink()
        self.seed_file.symlink_to(fake)
        with self.assertRaisesRegex(ValueError,"receipt_missing_or_symlink"):
            readiness.inspect(self.root,PIN,self.started-1)

if __name__ == "__main__":
    unittest.main()
