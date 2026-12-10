#!/usr/bin/env python3
"""Offline browser proof for private regional viewer. Device fixes are simulated, never field GPS proof."""
import argparse
import hashlib
import json
import os
from pathlib import Path

def need(ok, msg):
    if not ok:
        raise AssertionError(msg)

def main():
    os.umask(0o077)
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--viewer",type=Path,required=True)
    p.add_argument("--out",type=Path,required=True)
    a=p.parse_args()
    a.out.mkdir(mode=0o700,exist_ok=False)
    report={"status":"HOLD","checks":[],"network_attempts":[],
            "limits":["Chromium emulated offline, not a phone field test.",
                      "Device location callbacks are simulated.",
                      "No basemap, validated pedestrian routes, live alert or refuge validation."]}
    def passed(name):
        report["checks"].append(name)
    def open_page(pw):
        ctx=pw.chromium.launch_persistent_context(str(a.out/"profile"),headless=True,
            offline=True,viewport={"width":390,"height":844},is_mobile=True,has_touch=True)
        def block(route):
            report["network_attempts"].append(route.request.url)
            route.abort()
        ctx.route("http://**/*",block)
        ctx.route("https://**/*",block)
        ctx.add_init_script("""Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
          getCurrentPosition(ok,no){if(window.qaFix)ok({coords:window.qaFix,timestamp:Date.now()});else no({code:1});}
        }});""")
        page=ctx.pages[0]
        page.goto(a.viewer.resolve().as_uri(),wait_until="load")
        return ctx,page
    try:
        report["source_sha256"]=hashlib.sha256(a.viewer.read_bytes()).hexdigest()
        from playwright.sync_api import sync_playwright
        with sync_playwright() as pw:
            ctx,page=open_page(pw)
            need(page.evaluate("!navigator.onLine"),"OFFLINE_FLAG")
            need(page.locator("#legend input").count()==6,"LAYER_LEGEND_MISSING")
            counts=page.evaluate("Object.values(data.counts).reduce((a,b)=>a+b,0)")
            need(page.locator("#layers path,#layers circle").count()==counts,"FEATURE_RENDER_COUNT")
            report["features_rendered"]=counts
            passed("all captured geometry rendered with no network")
            # Transform the map center into actual screen coordinates, including letterboxing.
            page.locator("#map").scroll_into_view_if_needed()
            point=page.evaluate("()=>{const p=new DOMPoint(W/2,H/2).matrixTransform(map.getScreenCTM());return {x:p.x,y:p.y}}")
            page.mouse.click(point["x"],point["y"])
            need(page.locator("#marker circle").count()==1,"MANUAL_MARK_MISSING")
            page.locator("#keep").click()
            need(page.evaluate("!!localStorage.getItem(key)"),"MARK_NOT_SAVED")
            original=page.evaluate("localStorage.getItem(key)")
            page.locator("#locate").click()
            need("unavailable" in page.locator("#status").inner_text(),"DENIAL_NOT_SHOWN")
            need(page.evaluate("localStorage.getItem(key)")==original,"DENIAL_OVERWROTE_MARK")
            page.evaluate("window.qaFix={longitude:0,latitude:0,accuracy:10}")
            page.locator("#locate").click()
            need("outside" in page.locator("#status").inner_text(),"OUTSIDE_NOT_SHOWN")
            need(page.evaluate("localStorage.getItem(key)")==original,"OUTSIDE_OVERWROTE_MARK")
            passed("manual mark retained across denied and out-of-region simulated fixes")
            page.evaluate("window.qaFix={longitude:(w+e)/2,latitude:(s+n)/2,accuracy:25}")
            page.locator("#locate").click()
            need(page.locator("#marker ellipse").count()==1,"ACCURACY_MISSING")
            need("25 m" in page.locator("#status").inner_text(),"ACCURACY_LABEL")
            saved=page.evaluate("localStorage.getItem(key)")
            need(json.loads(saved)["kind"]=="device","DEVICE_FIX_NOT_SAVED")
            before=page.locator("#map").get_attribute("viewBox")
            page.locator("#plus").click()
            need(page.locator("#map").get_attribute("viewBox")!=before,"ZOOM_FAILED")
            page.locator("#reset").click()
            need(page.locator("#map").get_attribute("viewBox")==before,"RESET_FAILED")
            page.locator("#legend input").first.uncheck()
            need(page.locator("#layers g").first.evaluate("(g)=>g.style.display==='none'"),"LAYER_TOGGLE_FAILED")
            passed("simulated in-region fix, accuracy marker, zoom and layer toggles")
            ctx.close()
            ctx,page=open_page(pw)
            need(page.evaluate("localStorage.getItem(key)")==saved,"RESTART_STORAGE_LOST")
            need(page.locator("#marker circle").count()==1,"RESTART_MARK_LOST")
            need("not live" in page.locator("#status").inner_text(),"STALE_POSITION_UNLABELED")
            page.screenshot(path=str(a.out/"regional-offline.png"),full_page=True)
            passed("fresh browser process restores cached last position from same profile")
            page.locator("#forget").click()
            need(page.evaluate("localStorage.getItem(key)===null"),"DELETE_FAILED")
            page.reload(wait_until="load")
            need(page.locator("#marker circle").count()==0,"DELETED_MARK_RESTORED")
            passed("local position removal survives reload")
            ctx.close()
            need(not report["network_attempts"],"UNEXPECTED_NETWORK_ATTEMPTS")
            passed("zero intercepted HTTP(S) requests")
            report["status"]="REGIONAL_BROWSER_PROOF_PASSED_FIELD_REVIEW_REQUIRED"
    except Exception as e:
        report["error"]=f"{type(e).__name__}: {e}"
    finally:
        (a.out/"receipt.json").write_text(json.dumps(report,indent=2)+"\n")
        print(json.dumps(report,indent=2))
    return 0 if report["status"].startswith("REGIONAL_BROWSER_PROOF_PASSED") else 1
if __name__=="__main__":
    raise SystemExit(main())
