"""OSCAR Final v2.0 handbook-shaped local subset intake, no network."""
import argparse
import datetime as dt
import hashlib
import json
from pathlib import Path
import tempfile
import numpy as np
import xarray as xr
from oscar_hdf5 import open_oscar_dataset


def intake(path, day, bounds, kind):
    path = Path(path)
    date = dt.date.fromisoformat(day)
    if not 1993 <= date.year <= 2099 or kind not in ('synthetic', 'provider_unverified'):
        raise ValueError('unsupported date or source kind')
    if not path.is_file() or path.stat().st_size > 128 * 1024**2:
        raise ValueError('bounded local file required')
    with path.open('rb') as f:
        digest = hashlib.file_digest(f, 'sha256').hexdigest()
    south, north, west, east = bounds
    if not (-89 < south < north < 89 and -180 <= west < 180 and west < east <= west + 90):
        raise ValueError('invalid regional bounds')
    with open_oscar_dataset(path) as ds:
        if ds.attrs.get('id') != 'OSCAR_L4_OC_FINAL_V2.0' or ds.attrs.get('product_version') != 'v2.0':
            raise ValueError('wrong product metadata')
        time = ds['time']
        # Julian and Gregorian elapsed days agree over 1990 through 2099.
        expected = (date - dt.date(1990, 1, 1)).days + .5
        if (time.dims != ('time',) or time.size != 1 or time.attrs.get('calendar') != 'julian'
            or time.attrs.get('units') not in ('days since 1990-1-1', 'days since 1990-01-01')
            or abs(float(time.values[0]) - expected) > 1e-8
            or not np.isfinite(time.values).all()
            or time.attrs.get('time_bounds') != f'{day} 00:00:00 to {day} 23:59:59'):
            raise ValueError('unverified daily timestamp')
        lat, lon = ds['lat'], ds['lon']
        if (lat.dims != ('latitude',) or lon.dims != ('longitude',)
            or lat.attrs.get('units') != 'degrees_north' or lon.attrs.get('units') != 'degrees_east'):
            raise ValueError('unexpected coordinate metadata')
        y, x = np.asarray(lat.values), np.asarray(lon.values)
        if (not np.isfinite(y).all() or not np.isfinite(x).all() or (abs(y)>89.75).any()
            or (x<0).any() or (x>=360).any() or not np.allclose(np.diff(y), .25, rtol=0, atol=1e-9)
            or not np.allclose(np.diff(x), .25, rtol=0, atol=1e-9)):
            raise ValueError('unsupported native grid')
        ix = np.flatnonzero((y>=south)&(y<=north))
        wrapped = (x-west)%360+west
        jx = np.flatnonzero(wrapped<=east)
        jx = jx[np.argsort(wrapped[jx])]
        yy, xx = y[ix], wrapped[jx]
        if (len(ix)<3 or len(jx)<3 or len(ix)*len(jx)>250000
            or not np.allclose(np.diff(xx), .25, rtol=0, atol=1e-9)
            or yy[0]-south>=.25 or north-yy[-1]>=.25 or xx[0]-west>=.25 or east-xx[-1]>=.25):
            raise ValueError('incomplete or oversized requested region')
        arrays = []
        for name, direction in [('u','eastward'),('v','northward')]:
            var = ds[name]
            if (var.dims != ('time','longitude','latitude') or var.attrs.get('units') != 'm s-1'
                or var.attrs.get('standard_name') != direction+'_sea_water_velocity'):
                raise ValueError('unsupported velocity metadata')
            a = np.asarray(var.isel(time=0, latitude=ix, longitude=jx).transpose('latitude','longitude').values)
            if np.isinf(a).any() or (abs(a[np.isfinite(a)])>3).any():
                raise ValueError('velocity outside documented valid range')
            arrays.append([[None if np.isnan(v) else float(v) for v in row] for row in a])
    with path.open('rb') as f:
        if hashlib.file_digest(f,'sha256').hexdigest() != digest:
            raise ValueError('source changed during read')
    return dict(units='m/s',frame='east_north',lat=yy.tolist(),lon=xx.tolist(),u=arrays[0],v=arrays[1],provenance=dict(source_kind=kind,source_sha256=digest,product='OSCAR_L4_OC_FINAL_V2.0',day=day,bounds=list(bounds),provider_identity_verified=False))


def self_test():
    day='2020-01-01'; checks=0
    t=(dt.date.fromisoformat(day)-dt.date(1990,1,1)).days+.5
    ds=xr.Dataset(coords={'time':('time',[t],{'units':'days since 1990-1-1','calendar':'julian','time_bounds':day+' 00:00:00 to '+day+' 23:59:59'}),'lat':('latitude',[20.,20.25,20.5],{'units':'degrees_north'}),'lon':('longitude',np.arange(0,360,.25),{'units':'degrees_east'})},attrs={'id':'OSCAR_L4_OC_FINAL_V2.0','product_version':'v2.0'})
    a=np.zeros((1,1440,3));a[0,1439,0]=.5;a[0,0,1]=np.nan
    for name,direction,data in [('u','eastward',a),('v','northward',-a)]:
        ds[name]=(('time','longitude','latitude'),data,{'units':'m s-1','standard_name':direction+'_sea_water_velocity'})
    with tempfile.TemporaryDirectory() as tmp:
        p=Path(tmp)/'fixture.nc'
        ds.to_netcdf(p,engine='scipy',encoding={'u':{'_FillValue':-999.},'v':{'_FillValue':-999.}})
        box=(20,20.5,-.25,.25)
        r=intake(p,day,box,'synthetic')
        for ok in (r['lon']==[-.25,0,.25],r['lat']==[20,20.25,20.5],r['u'][0][0]==.5,r['v'][0][0]==-.5,r['u'][1][1] is None,len(r['provenance']['source_sha256'])==64,not r['provenance']['provider_identity_verified']):
            assert ok;checks+=1
        for date,bounds in [('2020-01-02',box),(day,(19,20.5,-.25,.25)),(day,(20,20.5,0,180))]:
            try: intake(p,date,bounds,'synthetic')
            except ValueError: checks+=1
            else: raise AssertionError('invalid selection accepted')
        for field,key,value in [('time','calendar','gregorian'),('u','units','knots'),('u','standard_name','geostrophic_eastward_sea_water_velocity')]:
            bad=ds.copy(deep=True);bad[field].attrs[key]=value;bad.to_netcdf(p,engine='scipy')
            try: intake(p,day,box,'synthetic')
            except ValueError: checks+=1
            else: raise AssertionError('invalid metadata accepted')
    print(json.dumps({'synthetic_checks_passed':checks,'provider_files_ingested':0}))


if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('--self-test',action='store_true');ap.add_argument('--input');ap.add_argument('--day');ap.add_argument('--bounds',nargs=4,type=float);ap.add_argument('--source-kind',choices=['synthetic','provider_unverified']);args=ap.parse_args()
    if args.self_test: self_test()
    elif all((args.input,args.day,args.bounds,args.source_kind)): print(json.dumps(intake(args.input,args.day,args.bounds,args.source_kind),allow_nan=False))
    else: ap.error('input, day, bounds (south north west east), source-kind required')
