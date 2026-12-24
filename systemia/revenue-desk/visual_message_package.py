"""Offline exact-message visual MIME preparation. Not a sender or permit."""
import hashlib
import html
import re
from email import policy
from email.message import EmailMessage
from email.parser import BytesParser
from inline_visual_canary import image_subtype, ImageRefs

ADDRESS = re.compile(r"[A-Za-z0-9.!#$%&'*+/=?^_{}|~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
MAX_IMAGE = 1048576
MAX_RAW = 4 * 1024 * 1024


def digest(value):
    return "sha256:" + hashlib.sha256(value).hexdigest()


def require(ok, code):
    if not ok:
        raise ValueError(code)


def validate(sender, recipient, subject, body, image, alt):
    for address in (sender, recipient):
        require(isinstance(address, str) and len(address) <= 254 and ADDRESS.fullmatch(address), "exact_mailbox_required")
    require(isinstance(subject, str) and 0 < len(subject) <= 200 and subject == subject.strip() and not any(ord(c) < 32 or ord(c) == 127 for c in subject), "exact_subject_required")
    require(isinstance(body, str) and 0 < len(body) <= 20000 and body == body.strip() and not any(ord(c) < 32 and c not in "\n\t" or ord(c) == 127 for c in body), "exact_plain_body_required")
    require(isinstance(alt, str) and 0 < len(alt) <= 200 and not any(ord(c) < 32 for c in alt), "visual_alt_required")
    require(isinstance(image, bytes) and 32 <= len(image) <= MAX_IMAGE, "visual_budget_hold")
    subtype = image_subtype(image)
    message = digest((subject + "\n\n" + body).encode("utf8"))
    visual = digest(image)
    cid = hashlib.sha256((sender + "\n" + recipient + "\n" + message + "\n" + visual).encode("utf8")).hexdigest() + "@evercraft-inline.invalid"
    return subtype, message, visual, cid


def expected_html(body, alt, cid):
    return ('<html><body><img src="cid:' + cid + '" alt="' +
            html.escape(alt, quote=True) +
            '" width="540" style="display:block;width:100%;max-width:540px;height:auto">' +
            '<p style="white-space:pre-wrap">' +
            html.escape(body).replace("\n", "<br>") +
            '</p></body></html>')


def build_visual_package(sender, recipient, subject, body, image, alt):
    subtype, _, _, cid = validate(sender, recipient, subject, body, image, alt)
    msg = EmailMessage(policy=policy.SMTP)
    msg["From"], msg["To"], msg["Subject"] = sender, recipient, subject
    msg.set_content(body)
    msg.add_alternative(expected_html(body, alt, cid), subtype="html")
    msg.get_payload()[1].add_related(image, maintype="image", subtype=subtype,
                                     cid="<" + cid + ">", disposition="inline")
    raw = msg.as_bytes()
    return raw, verify_visual_package(raw, sender, recipient, subject, body, image, alt)


def verify_visual_package(raw, sender, recipient, subject, body, image, alt):
    subtype, message, visual, cid = validate(sender, recipient, subject, body, image, alt)
    require(isinstance(raw, bytes) and len(raw) <= MAX_RAW, "mime_budget_hold")
    msg = BytesParser(policy=policy.default).parsebytes(raw)
    for name, expected in (("From", sender), ("To", recipient)):
        headers = msg.get_all(name, [])
        require(len(headers) == 1 and len(headers[0].addresses) == 1 and headers[0].addresses[0].addr_spec == expected, "mime_mailbox_mismatch")
    require(not any(msg.get_all(name) for name in ("Cc", "Bcc", "Resent-To", "Resent-Cc", "Resent-Bcc")), "mime_recipient_scope_hold")
    require(msg.get_all("Subject") == [subject], "mime_subject_mismatch")
    require(msg.get_content_type() == "multipart/alternative", "mime_alternative_missing")
    parts = list(msg.iter_parts())
    require(len(parts) == 2 and parts[0].get_content_type() == "text/plain" and parts[1].get_content_type() == "multipart/related", "mime_related_missing")
    require(parts[0].get_content().replace("\r\n", "\n") == body + "\n", "mime_body_mismatch")
    related = list(parts[1].iter_parts())
    require(len(related) == 2 and related[0].get_content_type() == "text/html" and related[1].get_content_type() == "image/" + subtype, "mime_visual_type_hold")
    markup, picture = related
    require(markup.get_content().replace("\r\n", "\n") == expected_html(body, alt, cid) + "\n", "mime_html_mismatch")
    refs = ImageRefs()
    refs.feed(markup.get_content())
    require(refs.sources == ["cid:" + cid], "mime_reference_hold")
    require(picture.get_all("Content-ID") == ["<" + cid + ">"] and picture.get_content_disposition() == "inline", "mime_visual_disposition_hold")
    require(picture.get_payload(decode=True) == image, "mime_visual_bytes_mismatch")
    require(not any(part.defects for part in msg.walk()), "mime_defects_hold")
    return {"schema": "evercraft.revenue.visual-package.v1",
            "message_sha256": message, "mime_sha256": digest(raw),
            "visual_sha256": visual, "visual_bytes": len(image),
            "mime_verified": True, "send_authority": False,
            "provider_write_performed": False, "mobile_render_verified": False}
