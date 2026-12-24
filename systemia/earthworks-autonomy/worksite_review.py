#!/usr/bin/env python3
"""Local, review-only worksite footage contact sheet. No inference or remote upload."""
import argparse
import hashlib
import html
import json
from pathlib import Path
import cv2


def sha(path):
    h=hashlib.sha256()
    with path.open('rb') as f:
        for block in iter(lambda:f.read(1024*1024),b''):
            h.update(block)
    return h.hexdigest()


def review(source, out, rights_ref, *, interval=1.0, max_seconds=60):
    source=Path(source); out=Path(out)
    if not source.is_file() or not rights_ref.strip() or not .5<=interval<=10 or not 1<=max_seconds<=120:
        raise ValueError('local source, rights reference and bounded sampling required')
    if source.stat().st_size>500*1024*1024: raise ValueError('source exceeds 500 MiB')
    if out.exists(): raise ValueError('output directory must not exist')
    before=sha(source)
    capture=cv2.VideoCapture(str(source))
    if not capture.isOpened(): raise ValueError('unreadable video')
    fps=capture.get(cv2.CAP_PROP_FPS); count=capture.get(cv2.CAP_PROP_FRAME_COUNT)
    if not 1<=fps<=120 or not 1<=count<=1e8: capture.release(); raise ValueError('invalid frame metadata')
    out.mkdir(mode=0o700,parents=False)
    stride=max(1,round(fps*interval)); rows=[]
    try:
        for i in range(0,min(int(count),int(fps*max_seconds)),stride):
            capture.set(cv2.CAP_PROP_POS_FRAMES,i)
            ok, frame=capture.read()
            if not ok: break
            actual=int(round(capture.get(cv2.CAP_PROP_POS_FRAMES)))-1
            if actual!=i: raise ValueError('seek mismatch')
            h,w=frame.shape[:2]
            if h>4320 or w>7680: raise ValueError('frame dimensions exceed limit')
            scale=min(1,640/w)
            if scale<1: frame=cv2.resize(frame,(int(w*scale),int(h*scale)),interpolation=cv2.INTER_AREA)
            name=f'frame-{i:08d}.jpg'
            if not cv2.imwrite(str(out/name),frame,[cv2.IMWRITE_JPEG_QUALITY,88]): raise ValueError('frame write failed')
            rows.append({'frame_index':i,'nominal_seconds':round(i/fps,3),'file':name,'sha256':sha(out/name),'observation':None})
    finally: capture.release()
    if not rows or sha(source)!=before: raise ValueError('no frames or source changed')
    packet={'schema':'evercraft.earthworks.footage-review.v1','source_sha256':before,'rights_reference_claim':rights_ref,'source_rights_verified':False,'time_basis':'nominal frame index / reported FPS; variable-frame-rate timing not verified','fps_reported':fps,'frames':rows,'review_required':True,'metric_accuracy_verified':False,'customer_delivery_authorized':False,'publication_authorized':False}
    (out/'receipt.json').write_text(json.dumps(packet,indent=2)+'\n',encoding='utf-8')
    cards=''.join(f'<figure><img src="{r["file"]}" alt="Extracted frame {r["frame_index"]}"><figcaption>~{r["nominal_seconds"]:.2f}s · frame {r["frame_index"]}<br>Observation: pending human review</figcaption></figure>' for r in rows)
    (out/'index.html').write_text('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>EarthWorks footage review</title><style>body{background:#101820;color:#e5ebee;font:16px system-ui;margin:24px}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px}figure{margin:0;background:#1e2933;padding:10px}img{width:100%;height:auto}small{overflow-wrap:anywhere}</style><h1>EarthWorks | Source footage review</h1><p>Provisional frame samples. Times are nominal; no machine identity, cycle, quantity or site measurement is inferred.</p><small>Source SHA-256: '+before+'<br>Rights reference (unverified): '+html.escape(rights_ref)+'</small><section>'+cards+'</section>',encoding='utf-8')
    return packet

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('source');p.add_argument('output');p.add_argument('--rights-ref',required=True);p.add_argument('--interval',type=float,default=1);p.add_argument('--max-seconds',type=int,default=60)
    a=p.parse_args();r=review(a.source,a.output,a.rights_ref,interval=a.interval,max_seconds=a.max_seconds);print(json.dumps({'frames':len(r['frames']),'source_sha256':r['source_sha256'],'review_required':True}))
