"""Bounded OSCAR NetCDF4/HDF5 fallback using the existing h5py installation.
Not a general NetCDF reader. Preserve the existing intake's CF and provenance gates.
"""
from contextlib import contextmanager
from pathlib import Path
import numpy as np
import xarray as xr


@contextmanager
def open_oscar_dataset(path):
    path = Path(path)
    with path.open('rb') as f:
        magic = f.read(8)
    if magic != b'\x89HDF\r\n\x1a\n':
        with xr.open_dataset(path, decode_times=False, mask_and_scale=True) as ds:
            yield ds
        return
    import h5py
    if path.stat().st_size > 128 * 1024**2:
        raise ValueError('oversized HDF5 input')
    with h5py.File(path, 'r') as h:
        def attrs(obj, names):
            result = {}
            for name in names:
                if name not in obj.attrs:
                    continue
                v = np.asarray(obj.attrs[name])
                if v.size != 1 or v.dtype.kind not in 'SUfiuO':
                    raise ValueError('unsupported HDF5 attribute: '+name)
                v = v.reshape(-1)[0]
                if isinstance(v, bytes):
                    v = v.decode('utf-8')
                elif isinstance(v, np.generic):
                    v = v.item()
                if not isinstance(v, (str, float, int)):
                    raise ValueError('unsupported HDF5 attribute value')
                result[name] = v
            return result

        def data(name, dims, shape, keys):
            if not isinstance(h.get(name, getlink=True), h5py.HardLink):
                raise ValueError('missing or indirect HDF5 variable: '+name)
            v = h[name]
            if (not isinstance(v, h5py.Dataset) or v.shape != shape or
                v.dtype.kind not in 'fiu' or v.dtype.itemsize > 8 or
                v.is_virtual or v.external):
                raise ValueError('unsupported HDF5 variable: '+name)
            for axis, dim in enumerate(dims):
                # Coordinate variables may themselves be the dimension scale.
                if name == dim and v.is_scale:
                    continue
                scales = list(v.dims[axis].values())
                if (len(scales) != 1 or scales[0].name != '/'+dim or
                    not isinstance(h.get(dim, getlink=True), h5py.HardLink) or
                    scales[0].id != h[dim].id or scales[0].shape != (shape[axis],)):
                    raise ValueError('unexpected HDF5 dimension scale: '+name)
            return dims, v[...], attrs(v, keys)

        def size(name, limit):
            if not isinstance(h.get(name, getlink=True), h5py.HardLink):
                raise ValueError('missing coordinate')
            v = h[name]
            if not isinstance(v, h5py.Dataset) or v.ndim != 1 or not 3 <= v.size <= limit:
                raise ValueError('unsupported coordinate size')
            return v.size

        ny, nx = size('lat', 719), size('lon', 1440)
        common = ('units','standard_name','_FillValue','missing_value','scale_factor','add_offset','_Unsigned')
        coordinates = {
            'lat': data('lat',('latitude',),(ny,),common),
            'lon': data('lon',('longitude',),(nx,),common),
            'time': data('time',('time',),(1,),common+('calendar','time_bounds')),
        }
        variables = {name:data(name,('time','longitude','latitude'),(1,nx,ny),common) for name in ('u','v')}
        raw = xr.Dataset(variables, coords=coordinates, attrs=attrs(h,('id','product_version')))
        decoded = xr.decode_cf(raw, decode_times=False, mask_and_scale=True)
        try:
            yield decoded
        finally:
            decoded.close()
            raw.close()
