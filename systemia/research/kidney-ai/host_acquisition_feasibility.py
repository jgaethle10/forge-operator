"""Read-only, development-only pixel inventory. No anomaly scoring, injection or holdout."""
import argparse,csv,hashlib,io,json,math,os,stat
from pathlib import Path
import numpy as np
MANIFEST_SHA='c53d297149289ecaec268ce2523ecf39a6566db88eef9e5110df97f75321b19f'
ROLES=('fit','calibration','evaluation')
BLOCK=256;STEP=320;TILE=48;TILE_STEP=64
MIN_BLOCKS=8;MIN_TILES=64 # provisional feasibility requirements, not statistical power claims

def digest(path):
    h=hashlib.sha256()
    with path.open('rb') as f:
        for b in iter(lambda:f.read(1024*1024),b''):h.update(b)
    return h.hexdigest()
def partition(w,h,identity):
    blocks=[(x,y) for y in range(0,h-BLOCK+1,STEP) for x in range(0,w-BLOCK+1,STEP)]
    # Role allocation uses only a fixed seed, slide digest and coordinates, never pixel contents.
    blocks.sort(key=lambda b:hashlib.sha256(f'002K-grid-v1:{identity}:{b[0]}:{b[1]}'.encode()).digest())
    return [(x,y,ROLES[i%3]) for i,(x,y) in enumerate(blocks)]
def quality(tile):
    rgb=np.asarray(tile,dtype=np.float32)/255
    if rgb.shape!=(TILE,TILE,3):raise ValueError('wrong tile shape')
    mx=rgb.max(2);sat=(mx-rgb.min(2))/(mx+1e-6);gray=rgb@np.array([.299,.587,.114],np.float32)
    mask=(gray<.92)&(sat>.035);fraction=float(mask.mean())
    if fraction<.70:return 'insufficient_tissue'
    dark=float((gray[mask]<.18).mean())
    if dark>.22:return 'dark_proxy'
    pen=(((rgb[:,:,0]>.48)&(rgb[:,:,0]>1.35*rgb[:,:,1])&(sat>.45))|((rgb[:,:,2]>.42)&(rgb[:,:,2]>1.35*rgb[:,:,0])&(sat>.45)))
    if pen.mean()>.012:return 'ink_proxy'
    gy,gx=np.gradient(gray)
    if np.hypot(gx,gy)[mask].mean()<.008:return 'focus_proxy'
    return 'eligible'
def count_block(img):
    a=np.asarray(img)
    if a.shape!=(BLOCK,BLOCK,3):raise ValueError('wrong block shape')
    counts={}
    for y in range(0,BLOCK-TILE+1,TILE_STEP):
        for x in range(0,BLOCK-TILE+1,TILE_STEP):
            k=quality(a[y:y+TILE,x:x+TILE]);counts[k]=counts.get(k,0)+1
    return counts


# KIDNEY-002K-B: fixed grid alternatives for acquisition feasibility only.
# No anomaly scores, no fitting, no final role assignment and no pooling of phases.
PHASES=((0,0),(160,0),(0,160),(160,160))
def phase_blocks(w,h,ox,oy):
    return [(x,y) for y in range(oy,h-BLOCK+1,STEP) for x in range(ox,w-BLOCK+1,STEP)]
def dense_count_block(img):
    a=np.asarray(img)
    if a.shape!=(BLOCK,BLOCK,4):raise ValueError('wrong block shape')
    counts={}
    for y in range(0,BLOCK-TILE+1,TILE):
        for x in range(0,BLOCK-TILE+1,TILE):
            tile=a[y:y+TILE,x:x+TILE]
            k='transparent' if np.any(tile[:,:,3]!=255) else quality(tile[:,:,:3])
            counts[k]=counts.get(k,0)+1
    return counts
def capacity(blocks,tiles):
    # Necessary only: 3 roles each requiring 8 blocks and 64 tiles.
    return blocks>=len(ROLES)*MIN_BLOCKS and tiles>=len(ROLES)*MIN_TILES

def inventory(root):
    import openslide
    root=Path(root).resolve(strict=True);p=root/'manifest.csv'
    raw=p.read_bytes()
    if hashlib.sha256(raw).hexdigest()!=MANIFEST_SHA:raise ValueError('manifest mismatch')
    rows=[r for r in csv.DictReader(io.StringIO(raw.decode())) if r['split']=='development']
    if len(rows)!=2 or len({r['participant_id'] for r in rows})!=2 or any(r['access']!='open' for r in rows):raise ValueError('development manifest invalid')
    # Do not list, open, hash or decode any holdout WSI.
    files=[]
    for r in rows:
        name=r['file_name'];f=root/name
        if Path(name).name!=name or not stat.S_ISREG(f.lstat().st_mode) or f.is_symlink() or digest(f)!=r['sha256']:raise ValueError('development image identity mismatch')
        files.append((f,r['sha256']))
    reports=[]
    for f,sha in files:
        with openslide.OpenSlide(str(f)) as slide:
            if slide.level_count<2:raise ValueError('missing archived analysis level')
            ds=float(slide.level_downsamples[1]);w,h=slide.level_dimensions[1]
            if not 3.95<=ds<=4.05 or max(w,h)>5000:raise ValueError('unexpected analysis geometry')
            mpp=[float(slide.properties[k]) for k in ('openslide.mpp-x','openslide.mpp-y')]
            if any(not math.isfinite(v) or abs(v-.2527)>.0001 for v in mpp):raise ValueError('unexpected physical calibration')
            phases=[]
            for ox,oy in PHASES:
                positions=phase_blocks(w,h,ox,oy)
                counts={};eligible_blocks=0
                for x,y in positions:
                    rgba=np.asarray(slide.read_region((int(x*ds),int(y*ds)),1,(BLOCK,BLOCK)))
                    c=dense_count_block(rgba)
                    eligible_blocks+=c.get('eligible',0)>0
                    for k,n in c.items():counts[k]=counts.get(k,0)+n
                eligible_tiles=counts.get('eligible',0)
                phases.append(dict(offset=[ox,oy],blocks=len(positions),eligible_blocks=eligible_blocks,
                    tiles=sum(counts.values()),eligible_tiles=eligible_tiles,reasons=counts,
                    necessary_capacity_met=capacity(eligible_blocks,eligible_tiles)))
            reports.append(dict(slide=len(reports)+1,analysis_dimensions=[w,h],analysis_downsample=ds,analysis_mpp=[v*ds for v in mpp],phases=phases))
        if digest(f)!=sha:raise ValueError('development file changed during read')
    return dict(schema='evercraft.kidney.002k-b.acquisition-feasibility.v1',source_sha256=digest(Path(__file__)),
        manifest_sha256=MANIFEST_SHA,slides=reports,
        each_slide_has_candidate_phase=all(any(p['necessary_capacity_met'] for p in r['phases']) for r in reports),
        role_assignment_performed=False,holdout_images_opened=0,anomaly_scoring_performed=False,
        protocol_frozen=False,execution_authorized=False,
        notes=['Four alternative grids overlap across phases: NEVER sum counts across phases.',
               'Same 48px quality thresholds, 48px nonoverlapping tile stride instead of 64px.',
               'Blocks remain separated by 64 analysis pixels within each phase.',
               'Necessary capacity is not proof of feasible role allocation or biological independence.',
               'Development feasibility only; a separate frozen role allocation and new participants are required.'])

def selftest():
    b=partition(4484,2910,'fixture');assert b==partition(4484,2910,'fixture');assert len(b)==len({(x,y) for x,y,r in b});assert set(r for x,y,r in b)==set(ROLES);assert max(sum(r==role for x,y,r in b) for role in ROLES)-min(sum(r==role for x,y,r in b) for role in ROLES)<=1;assert all(x%BLOCK==0 or x%STEP==0 for x,y,r in b);assert all(x+BLOCK<=4484 and y+BLOCK<=2910 for x,y,r in b)
    blank=np.full((TILE,TILE,3),255,np.uint8);assert quality(blank)=='insufficient_tissue';flat=np.full((TILE,TILE,3),[180,140,160],np.uint8);assert quality(flat)=='focus_proxy';dark=np.full((TILE,TILE,3),[40,10,30],np.uint8);assert quality(dark)=='dark_proxy';ink=np.full((TILE,TILE,3),[220,50,50],np.uint8);assert quality(ink)=='ink_proxy';assert count_block(np.full((BLOCK,BLOCK,3),255,np.uint8))=={'insufficient_tissue':16};return 11
def additional_checks():
    for ox,oy in PHASES:
        b=phase_blocks(4484,2910,ox,oy)
        assert b==phase_blocks(4484,2910,ox,oy)
        assert len(b)==len(set(b))
        assert all(x>=ox and y>=oy and x+BLOCK<=4484 and y+BLOCK<=2910 for x,y in b)
        assert all((x-ox)%STEP==0 and (y-oy)%STEP==0 for x,y in b)
    a=np.full((BLOCK,BLOCK,4),255,np.uint8)
    assert dense_count_block(a)=={'insufficient_tissue':25}
    a[:,:,3]=0
    assert dense_count_block(a)=={'transparent':25}
    assert capacity(24,192)
    assert not capacity(23,1000)
    assert not capacity(100,191)
    return 9
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--selftest',action='store_true');p.add_argument('--input',type=Path);p.add_argument('--output',type=Path);a=p.parse_args()
    checks=selftest()+additional_checks()
    if a.selftest:
        print(json.dumps({'check_groups_passed':checks,'host_inventory_executed':False}));raise SystemExit(0)
    if not a.input or not a.output:p.error('input and output required')
    r=inventory(a.input)
    with a.output.open('x') as f:json.dump(r,f,indent=2,sort_keys=True);f.write('\\n'.replace('\\n','\n'))
    print(json.dumps({'status':'ACQUISITION_FEASIBILITY_ONLY','check_groups_passed':checks,
        'each_slide_has_candidate_phase':r['each_slide_has_candidate_phase'],'slides':r['slides'],
        'holdout_images_opened':0},sort_keys=True))
