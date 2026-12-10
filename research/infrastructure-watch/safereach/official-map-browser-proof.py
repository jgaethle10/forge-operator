#!/usr/bin/env python3
"""Private SafeReach official map-pack acceptance using existing Playwright/Chromium.
No dependency installation or public deployment. Uses real packaged documents, synthetic marks only."""
import argparse
import hashlib
import json
import os
from pathlib import Path

def need(ok,msg):
    if not ok: raise AssertionError(msg)

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--pack",type=Path,required=True)
    p.add_argument("--out",type=Path,required=True)
    a=p.parse_args()
    a.out.mkdir(mode=0o700,exist_ok=False)
    report={"status":"HOLD","checks":[],"network_attempts":[],
            "limits":["Desktop Chromium offline emulation, not real phone proof.",
                      "Synthetic manual map marks, not GPS or route validation.",
                      "Human review of map legibility, edition and local coverage still required."]}
    def passed(name): report["checks"].append(name)
    def launch(pw):
        ctx=pw.chromium.launch_persistent_context(str(a.out/"profile"),headless=True,
            offline=True,viewport={"width":390,"height":844},is_mobile=True,has_touch=True,accept_downloads=True)
        def block(route):
            report["network_attempts"].append(route.request.url)
            route.abort()
        ctx.route("http://**/*",block)
        ctx.route("https://**/*",block)
        page=ctx.pages[0]
        page.goto(a.pack.resolve().as_uri(),wait_until="load")
        return ctx,page
    def loaded(page):
        page.wait_for_function("document.getElementById('map').complete && document.getElementById('map').naturalWidth>0")
        need(page.locator("#mapCard").is_visible(),"MAP_NOT_IMMEDIATELY_VISIBLE")
        need(not page.evaluate("navigator.onLine"),"OFFLINE_FLAG_MISSING")
    try:
        raw=a.pack.read_bytes()
        report["pack_sha256"]=hashlib.sha256(raw).hexdigest()
        report["pack_bytes"]=len(raw)
        from playwright.sync_api import sync_playwright
        with sync_playwright() as pw:
            ctx,page=launch(pw)
            loaded(page)
            count=page.locator("#region option").count()
            need(count>=1,"EMPTY_PACK")
            passed("opens directly to actual map while offline")
            # Every included map page must decode and retain its original PDF.
            page_sizes=[]
            for index in range(count):
                page.locator("#region").select_option(str(index))
                loaded(page)
                total=page.evaluate("current().images.length")
                need(total>=1,"EMPTY_REGION")
                for n in range(total):
                    if n:
                        page.locator("#next").click()
                        loaded(page)
                    page_sizes.append(page.locator("#map").evaluate("(i)=>[i.naturalWidth,i.naturalHeight]"))
                need(page.locator("#next").is_disabled(),"PAGE_END_NOT_GUARDED")
                expected=page.evaluate("current().sha256")
                with page.expect_download() as d:
                    page.locator("#pdf").click()
                dest=a.out/("original-"+str(index)+".pdf")
                d.value.save_as(dest)
                content=dest.read_bytes()
                need(content.startswith(b"%PDF-"),"ORIGINAL_PDF_INVALID")
                need(hashlib.sha256(content).hexdigest()==expected,"ORIGINAL_PDF_HASH_MISMATCH")
            report["page_dimensions"]=page_sizes
            report["regions_tested"]=count
            passed("all embedded map pages decode and exported original PDFs match source hashes")
            page.locator("#zoomIn").click()
            need(page.locator("#sheet").evaluate("(x)=>parseFloat(x.style.width)>100"),"ZOOM_FAILED")
            page.locator("#fit").click()
            page.locator("#mark").click()
            page.locator("#map").scroll_into_view_if_needed()
            point=page.locator("#map").evaluate("""i=>{const r=i.getBoundingClientRect();
                return {x:r.left+r.width/2,y:Math.max(r.top+10,Math.min(r.bottom-10,innerHeight/2))}}""")
            page.mouse.click(point["x"],point["y"])
            need(page.locator("#pin").is_visible(),"MANUAL_MARK_FAILED")
            page.locator("#remember").check()
            saved=page.evaluate("localStorage.getItem(key())")
            need(bool(saved),"MARK_NOT_SAVED")
            region=page.locator("#region").input_value()
            passed("zoom, manual mark and explicit local retention")
            ctx.close()
            ctx,page=launch(pw)
            loaded(page)
            need(page.locator("#region").input_value()==region,"REGION_NOT_RESTORED")
            need(page.evaluate("localStorage.getItem(key())")==saved,"MARK_NOT_RESTORED")
            need(page.locator("#pin").is_visible(),"PIN_NOT_VISIBLE_AFTER_RESTART")
            need("not live GPS" in page.locator("#status").inner_text(),"STALE_LABEL_MISSING")
            page.screenshot(path=str(a.out/"offline-map.png"),full_page=True)
            passed("new offline browser process restores region, page and manual mark")
            page.locator("#clear").click()
            need(page.evaluate("localStorage.getItem(key())===null"),"DELETE_FAILED")
            page.reload(wait_until="load")
            loaded(page)
            need(not page.locator("#pin").is_visible(),"REMOVED_MARK_REAPPEARED")
            passed("stored mark deletion survives reload")
            ctx.close()
            need(not report["network_attempts"],"UNEXPECTED_NETWORK_ATTEMPTS")
            passed("zero intercepted HTTP(S) resource attempts")
            report["status"]="OFFICIAL_MAP_BROWSER_PROOF_PASSED_FIELD_REVIEW_REQUIRED"
    except Exception as e:
        report["error"]=f"{type(e).__name__}: {e}"
    finally:
        (a.out/"receipt.json").write_text(json.dumps(report,indent=2)+"\n")
        print(json.dumps(report,indent=2))
    return 0 if report["status"].startswith("OFFICIAL_MAP_BROWSER_PROOF_PASSED") else 1
if __name__=="__main__":
    raise SystemExit(main())
