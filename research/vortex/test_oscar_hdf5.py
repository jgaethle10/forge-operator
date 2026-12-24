"""Real HDF5 container fixtures; no provider observations."""
from pathlib import Path
import json
import hashlib
import subprocess
import sys
import tempfile
import h5py
import numpy as np
from oscar_hdf5 import open_oscar_dataset


def fixture(p, bad=None):
    with h5py.File(p,'w') as h:
        h.attrs['id']='OSCAR_L4_OC_FINAL_V2.0'
        h.attrs['product_version']='v2.0'
        for name,n in [('latitude',3),('longitude',4),('time',1)]:
            s=h.create_dataset(name,data=np.arange(n,dtype='f8'));s.make_scale(name)
        for name,dim,values,units in [('lat','latitude',[20,20.25,20.5],'degrees_north'),('lon','longitude',[0,.25,.5,.75],'degrees_east')]:
            v=h.create_dataset(name,data=values);v.dims[0].attach_scale(h[dim]);v.attrs['units']=units
        t=h['time'];t[0]=10957.5;t.attrs['units']='days since 1990-1-1';t.attrs['calendar']='julian';t.attrs['time_bounds']='2020-01-01 00:00:00 to 2020-01-01 23:59:59'
        for name,direction,sign in [('u','eastward',1),('v','northward',-1)]:
            a=(np.arange(12,dtype='i2').reshape(1,4,3)*sign);a[0,0,1]=-999
            v=h.create_dataset(name,data=a,compression='gzip');v.attrs['_FillValue']=np.int16(-999);v.attrs['scale_factor']=.1;v.attrs['units']='m s-1';v.attrs['standard_name']=direction+'_sea_water_velocity'
            for i,dim in enumerate(('time','longitude','latitude')):v.dims[i].attach_scale(h[dim])
        if bad=='scale':h['u'].dims[1].detach_scale(h['longitude']);h['u'].dims[1].attach_scale(h['latitude'])
        if bad=='link':del h['u'];h['u']=h5py.SoftLink('/v')
        if bad=='attribute':h['v'].attrs['units']=['m s-1','knots']


def main():
    checks=[]
    def check(name,ok):checks.append({'name':name,'pass':bool(ok)})
    with tempfile.TemporaryDirectory() as t:
        p=Path(t)/'fixture.nc';fixture(p)
        with open_oscar_dataset(p) as ds:
            check('native dimensions',ds.u.dims==('time','longitude','latitude'))
            check('coordinate names',ds.lat.dims==('latitude',) and ds.lon.dims==('longitude',))
            check('scaled velocity',abs(float(ds.u.values[0,3,2])-1.1)<1e-12)
            check('signed velocity',abs(float(ds.v.values[0,3,2])+1.1)<1e-12)
            check('fill mask',np.isnan(ds.u.values[0,0,1]))
            check('raw Julian time',ds.time.attrs['calendar']=='julian' and ds.time.values[0]==10957.5)
            check('source metadata',ds.attrs['id']=='OSCAR_L4_OC_FINAL_V2.0' and ds.u.attrs['standard_name']=='eastward_sea_water_velocity')
        proc=subprocess.run([sys.executable,str(Path(__file__).resolve().parent/'oscar-final-intake.py'),'--input',str(p),'--day','2020-01-01','--bounds','20','20.5','0','.75','--source-kind','synthetic'],capture_output=True,text=True,check=True,timeout=60)
        grid=json.loads(proc.stdout)
        check('CLI original source fingerprint',grid['provenance']['source_sha256']==hashlib.sha256(p.read_bytes()).hexdigest())
        check('CLI missing value preserved',grid['u'][1][0] is None)
        check('CLI decoded velocity',abs(grid['u'][2][3]-1.1)<1e-12)
        check('CLI synthetic provenance',grid['provenance']['source_kind']=='synthetic' and grid['provenance']['provider_identity_verified'] is False)
        check('CLI normalized shape',len(grid['u'])==3 and len(grid['u'][0])==4)
        for bad in ('scale','link','attribute'):
            fixture(p,bad)
            try:
                with open_oscar_dataset(p):pass
            except ValueError:check('reject '+bad,True)
            else:check('reject '+bad,False)
    print(json.dumps({'passed':sum(x['pass'] for x in checks),'total':len(checks),'checks':checks,'provider_files':0},indent=2))
    if not all(x['pass'] for x in checks):raise SystemExit(1)

if __name__=='__main__':main()
