"""Run the synthetic Live Control browser acceptance suite in an authorized local environment.

Requires Python Playwright and a provisioned Chromium. Does not install software,
connect to an external service, or operate a host desktop.
"""
import argparse
import functools
import json
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright, expect

parser=argparse.ArgumentParser()
parser.add_argument("--chromium", help="Existing Chromium executable (optional)")
args=parser.parse_args()
root=Path(__file__).resolve().parent
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root)))
Thread(target=server.serve_forever,daemon=True).start()
origin=f'http://127.0.0.1:{server.server_port}/'
url=origin+'sandbox.html'
results=[]
try:
    with sync_playwright() as p:
        options={'headless':True}
        if args.chromium: options['executable_path']=args.chromium
        browser=p.chromium.launch(**options)
        print('chromium',browser.version)
        # Report a blocked navigation as a single environment failure, not 16 failed behaviors.
        probe=browser.new_page()
        try:
            probe.goto(url)
            expect(probe.locator('#state')).to_have_text('No active session')
        except Exception as e:
            print(json.dumps({'status':'blocked_or_startup_failed','error':str(e)[:600]}))
            raise SystemExit(2)
        finally: probe.close()
        for width,height in [(1280,800),(390,844)]:
            page=browser.new_page(viewport={'width':width,'height':height})
            errors=[]; external=[]
            page.on('pageerror',lambda e: errors.append(str(e)))
            page.on('request',lambda r: external.append(r.url) if not r.url.startswith(origin) else None)
            def reset():
                page.goto(url)
                expect(page.locator('#state')).to_have_text('No active session')
                page.locator('#start').click()
            def t(name,fn):
                try:
                    fn(); results.append({'viewport':width,'name':name,'pass':True})
                except Exception as e:
                    results.append({'viewport':width,'name':name,'pass':False,'error':str(e)[:600]})
            def manual():
                reset()
                page.locator('#propose').click()
                expect(page.locator('#proposal')).to_have_text('Pending: open')
                expect(page.locator('#opened')).to_have_text('No')
                page.locator('#apply').click()
                expect(page.locator('#opened')).to_have_text('Yes')
            def auto():
                reset()
                page.locator('#run').click()
                expect(page.locator('#finished')).to_have_text('Yes',timeout=7000)
                expect(page.locator('#state')).to_have_text('No active session')
                expect(page.locator('#progress')).to_contain_text('4 / 4')
            def interrupt(kind):
                reset()
                page.locator('#run').click()
                expect(page.locator('#proposal')).to_have_text('Pending: open')
                if kind=='escape': page.keyboard.press('Escape')
                else: page.locator('#'+kind).click()
                page.wait_for_timeout(1100)
                expect(page.locator('#opened')).to_have_text('No')
                expect(page.locator('#proposal')).to_have_text('Pending: none')
                expect(page.locator('#progress')).to_contain_text('0 / 4')
                if kind!='view': expect(page.locator('#state')).to_have_text('No active session')
            def restart():
                reset()
                page.locator('#run').click()
                expect(page.locator('#proposal')).to_have_text('Pending: open')
                page.locator('#start').click()
                page.wait_for_timeout(1100)
                expect(page.locator('#opened')).to_have_text('No')
                expect(page.locator('#proposal')).to_have_text('Pending: none')
                expect(page.locator('#state')).to_have_text('Mock session active')
            def layout():
                reset()
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
                assert not errors,errors
                assert not external,external
            t('manual proposal and apply',manual)
            t('automatic four-step completion',auto)
            for k in ['stop','takeover','escape','view']: t('interrupt '+k,lambda k=k:interrupt(k))
            t('restart invalidates queued action',restart)
            t('layout, no page errors or external requests',layout)
            page.close()
        browser.close()
finally:
    server.shutdown()
    server.server_close()
print(json.dumps({'status':'pass' if all(r['pass'] for r in results) and len(results)==16 else 'fail','passed':sum(r['pass'] for r in results),'total':len(results),'results':results},indent=2))
raise SystemExit(0 if len(results)==16 and all(r['pass'] for r in results) else 1)
