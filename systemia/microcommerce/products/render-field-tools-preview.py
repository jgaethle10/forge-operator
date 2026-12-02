#!/usr/bin/env python3
"""Render real, fictional-data Field Tools screenshots; no publication or checkout."""
import hashlib, json, os, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

source, output = map(lambda s: Path(s).resolve(), sys.argv[1:3])
output.mkdir(parents=True, exist_ok=True)
products = [
    ('job-estimate-kit.html', 'Evercraft Job Estimate Kit.html', '29ee01699787da3ee9c47619b903e90f85236de31faed66b704cead00908495e', '#example', '#totals', ['$277.80', '$177.80']),
    ('job-profit-check.html', 'Evercraft Job Profit Check.html', '3660035cd791193cd058794d20155227d9ac378a1a081158ca00c754deafd620', '#sample', '#metrics', ['$140.00', '$170.00', '$70.00', '$30.00']),
]
receipt = {'schema':'evercraft.field-tools.preview-capture.v1','fictional_data':True,'publication_authorized':False,'published':False,'captures':[]}
with sync_playwright() as pw:
    opts = {'headless': True}
    if os.environ.get('CHROMIUM_PATH'):
        opts['executable_path'] = os.environ['CHROMIUM_PATH']
    browser = pw.chromium.launch(**opts)
    for slug, alternative, digest, sample, metrics, expected in products:
        src = source / slug
        if not src.is_file(): src = source / alternative
        if hashlib.sha256(src.read_bytes()).hexdigest() != digest:
            raise ValueError('source hash mismatch: '+slug)
        page = browser.new_page(viewport={'width':1080,'height':1350},device_scale_factor=1,accept_downloads=False)
        errors, requests = [], []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('dialog', lambda dialog: dialog.accept())
        def block_network(route):
            requests.append(route.request.url)
            route.abort()
        page.route('http://**/*', block_network)
        page.route('https://**/*', block_network)
        page.set_content(src.read_text(encoding='utf-8'),wait_until='load')
        page.locator(sample).click()
        text = page.locator(metrics).inner_text()
        if not all(x in text for x in expected): raise ValueError('unexpected sample results: '+text)
        if errors or requests: raise RuntimeError(str({'errors':errors,'network':requests}))
        # Use the unchanged application UI; title and real sample outputs remain visible.
        for suffix, locator in [('full',None),('results',metrics)]:
            dest = output / (Path(slug).stem+'-'+suffix+'.png')
            if locator: page.locator(locator).screenshot(path=str(dest),animations='disabled')
            else: page.screenshot(path=str(dest),full_page=True,animations='disabled')
            receipt['captures'].append({'filename':dest.name,'sha256':hashlib.sha256(dest.read_bytes()).hexdigest(),'source_sha256':digest,'sample_assertions':expected})
        page.close()
    browser.close()
(output/'capture-receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
print(json.dumps(receipt,indent=2))
