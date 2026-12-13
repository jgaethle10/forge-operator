"""Offline self-only MIME canary, not a sender or delivery receipt."""
import base64
import hashlib
import re
from email import policy
from email.message import EmailMessage
from email.parser import BytesParser
from html.parser import HTMLParser

PLAIN = "Evercraft internal inline visual transport test. No commercial offer."
MAX_RAW = 4 * 1024 * 1024

def inputs(mailbox, nonce, image):
    if not isinstance(mailbox, str) or len(mailbox) > 254 or not re.fullmatch(r"[A-Za-z0-9.!#$%&'*+/=?^_{}|~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", mailbox):
        raise ValueError("invalid_self_mailbox")
    if not isinstance(nonce, str) or not re.fullmatch(r"[a-f0-9]{32}", nonce):
        raise ValueError("invalid_canary_nonce")
    if not isinstance(image, bytes) or not 32 <= len(image) <= 2 * 1024 * 1024 or not image.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError("invalid_canary_png")
    return "evercraft-canary-" + nonce + "@inline.invalid"

def build_self_canary(mailbox, nonce, image):
    cid = inputs(mailbox, nonce, image)
    msg = EmailMessage(policy=policy.SMTP)
    msg["From"] = mailbox
    msg["To"] = mailbox
    msg["Subject"] = "Evercraft internal inline canary " + nonce
    msg.set_content(PLAIN)
    msg.add_alternative('<html><body><p>Internal transport test only.</p><img src="cid:' + cid + '" alt="Internal visual transport test" width="320" style="max-width:100%;height:auto"></body></html>', subtype="html")
    msg.get_payload()[1].add_related(image, maintype="image", subtype="png", cid="<" + cid + ">", disposition="inline")
    return msg.as_bytes()

class ImageRefs(HTMLParser):
    def __init__(self):
        super().__init__()
        self.sources = []
    def handle_starttag(self, tag, attrs):
        if tag == "img":
            self.sources.append(dict(attrs).get("src"))

def verify_self_canary(raw, mailbox, nonce, image):
    cid = inputs(mailbox, nonce, image)
    if not isinstance(raw, bytes) or len(raw) > MAX_RAW:
        raise ValueError("invalid_raw_message")
    msg = BytesParser(policy=policy.default).parsebytes(raw)
    def require(ok, reason):
        if not ok:
            raise ValueError(reason)
    for name in ("From", "To"):
        headers = msg.get_all(name, [])
        require(len(headers) == 1 and len(headers[0].addresses) == 1 and headers[0].addresses[0].addr_spec.lower() == mailbox.lower(), "self_identity_mismatch")
    require(not any(msg.get_all(name) for name in ("Cc", "Bcc", "Resent-To", "Resent-Cc", "Resent-Bcc")), "unexpected_recipient")
    require(msg.get_all("Subject") == ["Evercraft internal inline canary " + nonce], "nonce_mismatch")
    require(msg.get_content_type() == "multipart/alternative", "missing_alternative")
    parts = list(msg.iter_parts())
    require(len(parts) == 2 and parts[0].get_content_type() == "text/plain" and parts[1].get_content_type() == "multipart/related", "wrong_mime_structure")
    require(parts[0].get_content().strip() == PLAIN, "fallback_mismatch")
    related = list(parts[1].iter_parts())
    require(len(related) == 2 and related[0].get_content_type() == "text/html" and related[1].get_content_type() == "image/png", "wrong_related_structure")
    html, visual = related
    refs = ImageRefs()
    refs.feed(html.get_content())
    require(refs.sources == ["cid:" + cid], "inline_reference_mismatch")
    require(visual.get_all("Content-ID") == ["<" + cid + ">"] and visual.get_content_disposition() == "inline", "inline_part_mismatch")
    require(visual.get_payload(decode=True) == image, "image_digest_mismatch")
    require(not any(p.defects for p in msg.walk()), "malformed_mime")
    return {"schema":"evercraft.revenue.inline-self-canary.v1","mime_verified":True,"image_sha256":hashlib.sha256(image).hexdigest(),"provider_origin_verified":False,"mobile_render_verified":False,"send_authority":False,"external_effects_authorized":False}

def verify_gmail_raw(raw_b64url, mailbox, nonce, image):
    if not isinstance(raw_b64url, str) or len(raw_b64url) > MAX_RAW * 2 or not re.fullmatch(r"[A-Za-z0-9_-]+={0,2}", raw_b64url):
        raise ValueError("invalid_gmail_raw")
    raw = base64.b64decode(raw_b64url + "=" * (-len(raw_b64url) % 4), altchars=b"-_", validate=True)
    return verify_self_canary(raw, mailbox, nonce, image)
