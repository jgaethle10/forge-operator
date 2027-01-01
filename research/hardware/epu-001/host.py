"""EPU GEMV host contract: signed INT8, row-major weights [outputs][K].
Transport-neutral transaction encoding, not a device driver or physical bus protocol.
"""
from dataclasses import dataclass
import struct
import operator
MAX_K=65535
LANES=16
@dataclass(frozen=True)
class Transaction:
    output_offset:int
    input_offset:int
    length:int
    mask:int
    payload:bytes

def _int8(values):
    result=[]
    for v in values:
        v=operator.index(v)
        if not -128<=v<=127: raise ValueError('INT8 range')
        result.append(v)
    return result

def plan(x,weights):
    x=_int8(x); weights=[_int8(row) for row in weights]
    if not x or not weights or any(len(w)!=len(x) for w in weights):
        raise ValueError('expected nonempty vector and rectangular output-major weights')
    for o in range(0,len(weights),LANES):
        count=min(LANES,len(weights)-o)
        for k in range(0,len(x),MAX_K):
            n=min(MAX_K,len(x)-k)
            payload=bytearray()
            for j in range(k,k+n):
                payload.extend(struct.pack('17b',x[j],*[weights[o+i][j] if i<count else 0 for i in range(LANES)]))
            yield Transaction(o,k,n,(1<<count)-1,bytes(payload))

def run(x,weights,transport):
    """Transport returns exactly 64 bytes: sixteen little-endian signed INT32 values.
    Caller must separately implement authentication, timeouts, reset, and physical handshake.
    Accumulate partial sums using Python arbitrary precision (no wrap at K>65535).
    No result returned on any failed transaction; no implicit retry or CPU fallback.
    """
    x=list(x); weights=[list(w) for w in weights]; out=[0]*len(weights)
    for t in plan(x,weights):
        raw=transport(t)
        if not isinstance(raw,bytes) or len(raw)!=64: raise ValueError('invalid result frame')
        vals=struct.unpack('<16i',raw)
        bound=t.length*16384
        for i,v in enumerate(vals):
            if not (t.mask>>i&1):
                if v!=0: raise ValueError('inactive lane nonzero')
            elif not -bound<=v<=bound: raise ValueError('partial sum outside bound')
            else: out[t.output_offset+i]+=v
    return out
