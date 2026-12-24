"""End-to-end OSCAR development pilot smoke test; synthetic data only."""
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import numpy as np
import xarray as xr

ROOT=Path(__file__).resolve().parent
DAY='2020-01-01'
R=6371000
O=4e-7

def fixture(path, missing=False):
    lat=np.arange(-35,35.25,.25)
    lon=np.arange(0,360,.25)
    u=np.broadcast_to(O*R*np.cos(np.deg2rad(lat)),(1,len(lon),len(lat))).copy()
    v=np.zeros_like(u)
    if missing:
        u[0][np.ix_((lon>=300)&(lon<=330),lat>0)]=np.nan
    t=(dt.date.fromisoformat(DAY)-dt.date(1990,1,1)).days+.5
    ds=xr.Dataset(coords={'time':('time',[t],{'units':'days since 1990-1-1','calendar':'julian','time_bounds':DAY+' 00:00:00 to '+DAY+' 23:59:59'}),'lat':('latitude',lat,{'units':'degrees_north'}),'lon':('longitude',lon,{'units':'degrees_east'})},attrs={'id':'OSCAR_L4_OC_FINAL_V2.0','product_version':'v2.0'})
    for name,direction,a in [('u','eastward',u),('v','northward',v)]:
        ds[name]=(('time','longitude','latitude'),a,{'units':'m s-1','standard_name':direction+'_sea_water_velocity'})
    ds.to_netcdf(path,engine='scipy',encoding={'u':{'_FillValue':-999.},'v':{'_FillValue':-999.}})

def run(path,day=DAY):
    return subprocess.run(['node',str(ROOT/'oscar-day-pilot.mjs'),str(path),day,'synthetic'],capture_output=True,text=True,timeout=120,env={**os.environ,'VORTEX_PYTHON':os.sys.executable})

def main():
    checks=[]
    def check(name,condition):
        checks.append({'name':name,'pass':bool(condition)})
    with tempfile.TemporaryDirectory() as tmp:
        p=Path(tmp)/'synthetic.nc';fixture(p);sha=hashlib.sha256(p.read_bytes()).hexdigest()
        proc=run(p);report=json.loads(proc.stdout);rows=report['regions']
        check('complete replay exits zero',proc.returncode==0)
        check('four usable regions',report['usableRegions']==4)
        check('source identity preserved',report['sourceSha256']==sha and report['sourceKind']=='synthetic' and report['providerIdentityVerified'] is False)
        check('all coverage complete',all(r['coverage']==1 for r in rows))
        check('signed curl matches imposed field',all(r['meanCurl']*(1 if r['bounds'][0]>0 else -1)>0 for r in rows))
        check('boundary circulation matches imposed sign',all(r['boundaryCirculation']*(1 if r['bounds'][0]>0 else -1)>0 for r in rows))
        check('below nominal threshold',all(r['sensitivity'][1]['sign']=='ambiguous' for r in rows))
        check('threshold results complete',all(len(r['sensitivity'])==3 for r in rows))
        check('source unchanged',hashlib.sha256(p.read_bytes()).hexdigest()==sha)
        check('holdout rejected',run(p,'2021-01-01').returncode!=0)
        fixture(p,missing=True);proc2=run(p);held=json.loads(proc2.stdout)
        check('partial replay exits two',proc2.returncode==2)
        check('three usable regions',held['usableRegions']==3)
        check('missing North Atlantic held',held['regions'][0]['status']=='insufficient_coverage' and held['regions'][0]['meanCurl'] is None and held['regions'][0]['boundaryCirculation'] is None)
        print(json.dumps({'checks':checks,'passed':sum(x['pass'] for x in checks),'total':len(checks),'clean':report,'missing':held},indent=2))
        if not all(x['pass'] for x in checks): raise SystemExit(1)

if __name__=='__main__':main()
