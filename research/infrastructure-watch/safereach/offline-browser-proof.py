#!/usr/bin/env python3
"""Actual browser acceptance for offline export. Requires existing Python Playwright + Chromium.
No package installation, networking, production changes or real household data."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import struct
import zlib

def png_fixture():
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag+data)&0xffffffff)
    return (b"\x89PNG\r\n\x1a\n" +
            chunk(b"IHDR",struct.pack(">IIBBBBB", 32, 24, 8, 2, 0, 0, 0)) +
            chunk(b"IDAT",zlib.compress((b"\0"+b"\x13\x56\x89"*32)*24)) + chunk(b"IEND",b""))

def need(ok, message):
    if not ok:
        raise AssertionError(message)

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--out",type=Path,required=True)
    p.add_argument("--chromium",help="Optional existing Chromium executable, no download")
    a=p.parse_args()
    a.out.mkdir(mode=0o700,exist_ok=False)
    source=Path(__file__).with_name("offline-plan-preview.html").resolve()
    report={"status":"HOLD","source_sha256":hashlib.sha256(source.read_bytes()).hexdigest(),
            "checks":[],"network_attempts":[],"limits":["Chromium desktop engine, mobile viewport only.",
            "Offline browser emulation, not physical phone airplane mode.",
            "Synthetic image and notes, not a validated evacuation route.",
            "No GPS, routing, real network peer or mobile Files app tested."]}
    def passed(name):
        report["checks"].append(name)
    def context(browser):
        c=browser.new_context(offline=True,viewport={"width":390,"height":844},
                             is_mobile=True,has_touch=True,accept_downloads=True)
        def block(route):
            report["network_attempts"].append(route.request.url)
            route.abort()
        c.route("http://**/*",block)
        c.route("https://**/*",block)
        return c
    def export(page,name):
        with page.expect_download() as event:
            page.locator("#save").click()
        d=event.value
        path=a.out/name
        d.save_as(path)
        need(d.failure() is None,"DOWNLOAD_FAILED")
        return path
    def attached(page,data,mime,name):
        page.locator("#map").set_input_files({"name":name,"mimeType":mime,"buffer":data})
        page.wait_for_function("!document.getElementById('save').disabled")
    try:
        from playwright.sync_api import sync_playwright
        with sync_playwright() as pw:
            kw={"headless":True}
            if a.chromium:
                kw["executable_path"]=a.chromium
            browser=pw.chromium.launch(**kw)
            report["browser_version"]=browser.version
            ctx=context(browser)
            page=ctx.new_page()
            page.goto(source.as_uri(),wait_until="load")
            need(page.locator("h1").inner_text()=="My evacuation plan","OFFLINE_OPEN_FAILED")
            need(page.evaluate("!navigator.onLine"),"OFFLINE_FLAG_MISSING")
            passed("preview opens locally with browser networking disabled")
            blank=export(page,"blank-plan.html")
            passed("blank plan export")
            page.locator("#place").fill("SYNTHETIC QA ONLY")
            page.locator("#destination").fill("TEST DESTINATION, not real refuge")
            payload='<img src="https://example.invalid/pixel" onerror="alert(1)"> & <script>alert(2)</script>'
            page.locator("#primary").fill(payload)
            page.locator("details summary").click()
            page.locator("#source").fill("Synthetic fixture, no official designation")
            page.locator("#backup").fill("Synthetic alternative only")
            data=png_fixture()
            attached(page,data,"image/png","fixture.png")
            need(page.locator("#mapPreview").evaluate("(i)=>!i.hidden && i.naturalWidth===32"),"MAP_PREVIEW_FAILED")
            page.locator("#pinX").fill("25")
            page.locator("#pinY").fill("75")
            page.locator("#mark").click()
            need(page.locator("#mapPin").evaluate("(i)=>!i.hidden && i.style.left==='25%' && i.style.top==='75%'"),"PIN_NOT_MARKED")
            page.locator("#keep").click()
            page.wait_for_function("document.getElementById('cacheStatus').textContent.startsWith('Map and mark saved')")
            page.locator("#pinX").fill("30")
            page.locator("#pinY").fill("60")
            page.locator("#mark").click()
            # Wait for the actual committed IndexedDB record, not a previous success message.
            page.wait_for_function("""async()=>{const snap=await storage('readonly',s=>s.get('last'));return snap?.pin?.x===0.3 && snap?.pin?.y===0.6}""")
            good=export(page,"synthetic-plan.html")
            page.reload(wait_until="load")
            page.wait_for_function("document.getElementById('cacheStatus').textContent.startsWith('Restored last saved map')")
            need(page.locator("#mapPreview").evaluate("(i)=>i.complete && i.naturalWidth===32"),"CACHED_MAP_NOT_RESTORED")
            need(page.locator("#mapPin").evaluate("(i)=>!i.hidden && i.style.left==='30%' && i.style.top==='60%'"),"CACHED_PIN_NOT_RESTORED")
            passed("opt-in local map and last manual mark restored after offline reload")
            passed("map and notes exported")
            attached(page,b"not an image","image/png","bad.png")
            need(page.locator("#mapPreview").evaluate("(i)=>i.hidden && !i.hasAttribute('src')"),"INVALID_IMAGE_RETAINED")
            need("signature" in page.locator("#status").inner_text(),"INVALID_IMAGE_NOT_REJECTED")
            bad=export(page,"invalid-image-plan.html")
            page.reload(wait_until="load")
            page.wait_for_function("document.getElementById('cacheStatus').textContent.startsWith('Restored last saved map')")
            need(page.locator("#mapPin").evaluate("(i)=>!i.hidden && i.style.left==='30%'"),"LAST_GOOD_SNAPSHOT_LOST")
            page.locator("#forget").click()
            page.wait_for_function("document.getElementById('cacheStatus').textContent==='Stored map and mark removed.'")
            page.reload(wait_until="load")
            need(page.locator("#mapPreview").evaluate("(i)=>i.hidden"),"DELETED_MAP_RESTORED")
            passed("invalid replacement preserves last good stored snapshot; removal clears it")
            passed("invalid attachment rejected and previous image cleared")
            ctx.close()
            browser.close()
            # Entire new browser process, no cached shell, no original page or local storage.
            browser=pw.chromium.launch(**kw)
            ctx=context(browser)
            page=ctx.new_page()
            for path in (blank,good,bad):
                page.goto(path.resolve().as_uri(),wait_until="load")
                need(page.evaluate("!navigator.onLine"),"REOPEN_NOT_OFFLINE")
                need("not verified by SafeReach" in page.locator("body").inner_text(),"MISSING_PROVENANCE")
                need(page.locator("script").count()==0,"UNEXPECTED_SCRIPT_IN_EXPORT")
                if path==blank:
                    need("Plan incomplete" in page.locator("body").inner_text(),"MISSING_UNKNOWN_STATE")
                elif path==good:
                    need(payload in page.locator("body").inner_text(),"INPUT_NOT_PRESERVED_AS_TEXT")
                    need(page.locator("img").count()==1,"UNEXPECTED_IMAGE_OR_INJECTION")
                    need(page.locator("img").evaluate("(i)=>i.complete && i.naturalWidth===32 && i.naturalHeight===24"),"OFFLINE_MAP_NOT_DECODED")
                    need(page.locator("img").get_attribute("src").startswith("data:image/png;base64,"),"MAP_NOT_EMBEDDED")
                    need("Last marked location:" in page.locator("body").inner_text(),"EXPORTED_MARK_LABEL_MISSING")
                    need(page.locator("span[aria-hidden=true]").evaluate("(i)=>i.style.left==='30%' && i.style.top==='60%'"),"EXPORTED_MARK_MISSING")
                    page.screenshot(path=str(a.out/"offline-mobile-viewport.png"),full_page=True)
                else:
                    need(page.locator("img").count()==0,"STALE_IMAGE_EXPORTED")
            passed("fresh browser process opens all exports offline; map decodes, incomplete state retained, hostile input inert")
            ctx.close()
            browser.close()
            need(not report["network_attempts"],"UNEXPECTED_NETWORK_ATTEMPTS")
            passed("zero HTTP(S) resource attempts observed by browser interception")
            report["artifacts"]={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in a.out.iterdir() if p.is_file()}
            report["status"]="BROWSER_OFFLINE_PROOF_PASSED_MOBILE_FIELD_TEST_REQUIRED"
    except Exception as e:
        report["error"]=f"{type(e).__name__}: {e}"
    finally:
        (a.out/"receipt.json").write_text(json.dumps(report,indent=2)+"\n")
        print(json.dumps(report,indent=2))
    return 0 if report["status"].startswith("BROWSER_OFFLINE_PROOF_PASSED") else 1

if __name__=="__main__":
    raise SystemExit(main())
