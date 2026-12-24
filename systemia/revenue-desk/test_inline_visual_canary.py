import base64
import unittest
from email import policy
from email.parser import BytesParser
from inline_visual_canary import build_self_canary, verify_self_canary, verify_gmail_raw

MAIL = "owner@example.test"
NONCE = "a" * 32
IMAGE = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD1sAAAAASUVORK5CYII=")

class InlineCanaryTests(unittest.TestCase):
    def setUp(self):
        self.raw = build_self_canary(MAIL, NONCE, IMAGE)
    def verify(self, raw):
        return verify_self_canary(raw, MAIL, NONCE, IMAGE)
    def mutate(self, fn):
        msg = BytesParser(policy=policy.SMTP).parsebytes(self.raw)
        fn(msg)
        return msg.as_bytes()
    def test_round_trip(self):
        receipt = self.verify(self.raw)
        self.assertTrue(receipt["mime_verified"])
        for key in ("provider_origin_verified", "mobile_render_verified", "send_authority", "external_effects_authorized"):
            self.assertFalse(receipt[key])
    def test_gmail_raw_shape(self):
        raw = base64.urlsafe_b64encode(self.raw).decode().rstrip("=")
        self.assertTrue(verify_gmail_raw(raw, MAIL, NONCE, IMAGE)["mime_verified"])
    def test_nonself_denied(self):
        with self.assertRaises(ValueError):
            self.verify(self.mutate(lambda m: m.replace_header("To", "other@example.test")))
    def test_cc_denied(self):
        with self.assertRaises(ValueError):
            self.verify(self.mutate(lambda m: m.__setitem__("Cc", "other@example.test")))
    def test_attachment_denied(self):
        with self.assertRaises(ValueError):
            self.verify(self.mutate(lambda m: m.get_payload()[1].get_payload()[1].replace_header("Content-Disposition", "attachment")))
    def test_cid_denied(self):
        with self.assertRaises(ValueError):
            self.verify(self.mutate(lambda m: m.get_payload()[1].get_payload()[1].replace_header("Content-ID", "<wrong@example.test>")))
    def test_wrong_image_denied(self):
        with self.assertRaises(ValueError):
            verify_self_canary(self.raw, MAIL, NONCE, IMAGE + b"changed")
    def test_nonce_denied(self):
        with self.assertRaises(ValueError):
            verify_self_canary(self.raw, MAIL, "b" * 32, IMAGE)
    def test_header_injection_denied(self):
        with self.assertRaises(ValueError):
            build_self_canary(MAIL + "\r\nBcc: other@example.test", NONCE, IMAGE)
    def test_wrong_fallback_denied(self):
        with self.assertRaises(ValueError):
            self.verify(self.mutate(lambda m: m.get_payload()[0].set_content("wrong")))
