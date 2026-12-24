"""Bounded local NetCDF intake. No network, no observational validation claim."""
import argparse
import hashlib
import json
from pathlib import Path
import tempfile
import numpy as np
import xarray as xr


def convert(path, profile, stamp, source_kind):
    path = Path(path)
    if not path.is_file() or path.stat().st_size > 128 * 1024**2:
        raise ValueError('local file <=128 MiB required')
    with path.open('rb') as f:
        digest = hashlib.file_digest(f, 'sha256').hexdigest()
    names = ('u', 'v', 'sea_water_velocity') if profile == 'oscar' else ('u10', 'v10', 'wind')
    if profile not in ('oscar', 'era5') or source_kind not in ('synthetic', 'provider_unverified'):
        raise ValueError('unsupported profile or source kind')
    with xr.open_dataset(path, decode_cf=True, mask_and_scale=True) as ds:
        def axis(choices):
            found = [x for x in choices if x in ds.coords]
            if len(found) != 1 or ds[found[0]].dims != (found[0],):
                raise ValueError('ambiguous or nonrectilinear coordinate')
            return found[0]
        lat, lon, time = axis(('lat','latitude')), axis(('lon','longitude')), axis(('time','valid_time'))
        times = ds[time].values
        if times.dtype.kind != 'M' or np.isnat(times).any():
            raise ValueError('decoded UTC datetime axis required')
        wanted = np.datetime64(stamp, 'ns')
        ix = np.flatnonzero(times.astype('datetime64[ns]') == wanted)
        if len(ix) != 1:
            raise ValueError('exact unique timestamp required')
        axes = []
        for name, allowed in [(lat, ('degrees_north','degree_north','degrees_N')), (lon, ('degrees_east','degree_east','degrees_E'))]:
            a = np.asarray(ds[name].values, dtype=float)
            if ds[name].attrs.get('units') not in allowed or len(a)<3 or not np.isfinite(a).all():
                raise ValueError('invalid geographic axis')
            axes.append(a)
        y,x = axes
        dy = np.diff(y); dx = (np.diff(x)+180)%360-180
        if (abs(y)>=89).any() or (abs(x)>360).any() or not dy[0] or not dx[0] or abs(dx[0])>=90 or abs(dx[0])*(len(x)-1)>=360-1e-7 or not np.allclose(dy,dy[0],rtol=0,atol=1e-8) or not np.allclose(dx,dx[0],rtol=0,atol=1e-8) or len(x)*len(y)>250000:
            raise ValueError('unsupported grid or size; subset before intake')
        arrays=[]
        for name,direction in zip(names[:2],('eastward','northward')):
            var=ds[name]
            if set(var.dims)!={lat,lon,time} or var.attrs.get('standard_name')!=direction+'_'+names[2] or var.attrs.get('units') not in ('m/s','m s-1','m s**-1','m s^-1'):
                raise ValueError('unverified velocity semantics, units or dimensions')
            a=np.asarray(var.isel({time:int(ix[0])}).transpose(lat,lon).values,dtype=float)
            if np.isinf(a).any(): raise ValueError('infinite velocity')
            arrays.append([[None if np.isnan(v) else float(v) for v in row] for row in a])
    with path.open('rb') as f:
        if hashlib.file_digest(f,'sha256').hexdigest()!=digest: raise ValueError('source changed during read')
    return dict(units='m/s',frame='east_north',lat=y.tolist(),lon=x.tolist(),u=arrays[0],v=arrays[1],provenance=dict(profile=profile,source_kind=source_kind,source_sha256=digest,time=str(wanted),provider_identity_verified=False))


def self_test():
    checks=0
    with tempfile.TemporaryDirectory() as tmp:
        p=Path(tmp)/'fixture.nc'
        for profile in ('oscar','era5'):
            u,v,suffix=('u','v','sea_water_velocity') if profile=='oscar' else ('u10','v10','wind')
            time='time' if profile=='oscar' else 'valid_time'
            ds=xr.Dataset(coords={time:[np.datetime64('2020-01-01'),np.datetime64('2020-01-02')],'latitude':('latitude',[31.,30.,29.],{'units':'degrees_north'}),'longitude':('longitude',[179.,180.,-179.],{'units':'degrees_east'})})
            a=np.arange(18,dtype=float).reshape(2,3,3);a[1,0,1]=np.nan
            for name,direction,values in [(u,'eastward',a),(v,'northward',-a)]:
                ds[name]=((time,'longitude','latitude'),values,{'units':'m s-1','standard_name':direction+'_'+suffix})
            ds.to_netcdf(p,engine='scipy')
            r=convert(p,profile,'2020-01-02','synthetic')
            for ok in (r['u'][1][0] is None,r['u'][2][1]==14,r['v'][2][1]==-14,r['lat']==[31,30,29],len(r['provenance']['source_sha256'])==64):
                assert ok;checks+=1
            for bad_stamp in ('2020-01-03','2020-01-01T12:00'):
                try: convert(p,profile,bad_stamp,'synthetic')
                except ValueError: checks+=1
                else: raise AssertionError('timestamp accepted')
            ds[u].attrs['units']='knots';ds.to_netcdf(p,engine='scipy')
            try: convert(p,profile,'2020-01-02','synthetic')
            except ValueError: checks+=1
            else: raise AssertionError('bad units accepted')
    print(json.dumps({'synthetic_checks_passed':checks,'observations_ingested':0}))


if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('--self-test',action='store_true');ap.add_argument('--input');ap.add_argument('--profile',choices=['oscar','era5']);ap.add_argument('--time');ap.add_argument('--source-kind',choices=['synthetic','provider_unverified']);args=ap.parse_args()
    if args.self_test: self_test()
    elif all((args.input,args.profile,args.time,args.source_kind)): print(json.dumps(convert(args.input,args.profile,args.time,args.source_kind),allow_nan=False))
    else: ap.error('input, profile, time and source-kind required')
