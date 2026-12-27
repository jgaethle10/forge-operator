import base64
import re
import unittest
from pathlib import Path
from email import policy
from email.parser import BytesParser
from visual_message_package import build_visual_package, verify_visual_package, digest

SENDER = "owner@example.test"
RECIPIENT = "buyer@example.test"
SUBJECT = "A proposed reservation workflow"
BODY = "Hi there,\nHere is the proposed workflow.\nReply if you would like to discuss it."
ALT = "Proposed reservation workflow, sample data"
GIF = base64.b64decode(re.search(r"export function gifVisual\(\)\{return '([^']+)'", Path(__file__).with_name("owned-inline-owner-consent.mjs").read_text()).group(1))
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD1sAAAAASUVORK5CYII=")

class VisualPackageTests(unittest.TestCase):
    def setUp(self):
        self.args = (SENDER, RECIPIENT, SUBJECT, BODY, GIF, ALT)
        self.raw, self.receipt = build_visual_package(*self.args)

    def mutate(self, fn):
        msg = BytesParser(policy=policy.SMTP).parsebytes(self.raw)
        fn(msg)
        return msg.as_bytes()

    def test_exact_review_hashes(self):
        self.assertEqual(self.receipt["message_sha256"], digest((SUBJECT+"\n\n"+BODY).encode()))
        self.assertEqual(self.receipt["visual_sha256"], digest(GIF))
        self.assertEqual(self.receipt["mime_sha256"], digest(self.raw))
        self.assertFalse(self.receipt["send_authority"])
        self.assertFalse(self.receipt["mobile_render_verified"])

    def test_png_compatibility(self):
        raw, receipt = build_visual_package(SENDER, RECIPIENT, SUBJECT, BODY, PNG, ALT)
        self.assertTrue(receipt["mime_verified"])
        self.assertIn(b"Content-Type: image/png", raw)

    def test_image_first_and_safe_markup(self):
        raw, _ = build_visual_package(SENDER, RECIPIENT, SUBJECT, "Hello <script> & welcome", GIF, ALT)
        markup = BytesParser(policy=policy.default).parsebytes(raw).get_payload()[1].get_payload()[0].get_content()
        self.assertLess(markup.index("<img"), markup.index("<p"))
        self.assertIn("&lt;script&gt;", markup)

    def test_recipient_tamper(self):
        with self.assertRaisesRegex(ValueError, "mailbox_mismatch"):
            verify_visual_package(self.mutate(lambda m: m.replace_header("To", "other@example.test")), *self.args)

    def test_cc_tamper(self):
        with self.assertRaisesRegex(ValueError, "recipient_scope"):
            verify_visual_package(self.mutate(lambda m: m.__setitem__("Cc", "other@example.test")), *self.args)

    def test_body_tamper(self):
        with self.assertRaisesRegex(ValueError, "body_mismatch"):
            verify_visual_package(self.mutate(lambda m: m.get_payload()[0].set_content("Altered")), *self.args)

    def test_visual_disposition_tamper(self):
        with self.assertRaisesRegex(ValueError, "disposition_hold"):
            verify_visual_package(self.mutate(lambda m: m.get_payload()[1].get_payload()[1].replace_header("Content-Disposition", "attachment")), *self.args)

    def test_visual_tamper(self):
        with self.assertRaisesRegex(ValueError, "visual_bytes_mismatch"):
            verify_visual_package(self.mutate(lambda m: m.get_payload()[1].get_payload()[1].set_payload(base64.b64encode(GIF[:-1]+b"x").decode())), *self.args)

    def test_header_injection(self):
        with self.assertRaisesRegex(ValueError, "subject_required"):
            build_visual_package(SENDER, RECIPIENT, SUBJECT+"\nBcc: other@example.test", BODY, GIF, ALT)
