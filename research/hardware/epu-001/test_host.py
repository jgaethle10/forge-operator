import unittest, random, struct, pathlib, sys, json
from host import plan,run,MAX_K
# Reuse the existing V3 software model, not RTL.
if len(sys.argv)>1 and sys.argv[1].startswith('--model-dir='):
    sys.path.insert(0,sys.argv.pop(1).split('=',1)[1])
from gemv import Engine

def transport(t):
    e=Engine();e.edge(start=(t.length,t.mask))
    if len(t.payload)!=17*t.length: raise AssertionError('payload length')
    for row in struct.iter_unpack('17b',t.payload): e.edge(data=(row[0],row[1:]))
    if not e.done: raise AssertionError('completion')
    return struct.pack('<16i',*e.output)

class TestHost(unittest.TestCase):
    def test_random(self):
        r=random.Random(3038); lanes=0; transactions=0
        for _ in range(200):
            m=r.randint(1,65); k=r.randint(1,129)
            x=[r.randint(-128,127) for _ in range(k)]
            w=[[r.randint(-128,127) for _ in x] for _ in range(m)]
            self.assertEqual(run(x,w,transport),[sum(a*b for a,b in zip(x,row)) for row in w]); lanes+=m
            transactions+=(m+15)//16
        print(f'RANDOM_CASES=200 OUTPUTS={lanes} TRANSACTIONS={transactions}')
    def test_chunk(self):
        k=MAX_K+1;x=[-128]*k;w=[[-128]*k]
        t=list(plan(x,w));self.assertEqual([p.length for p in t],[MAX_K,1]);self.assertEqual(run(x,w,transport),[k*16384])
    def test_over_int32(self):
        k=131073;x=[-128]*k;w=[[-128]*k]
        self.assertEqual(run(x,w,transport),[2147500032])
    def test_mask_and_packing(self):
        x=[-128,127];w=[[i,-i] for i in range(17)];t=list(plan(x,w))
        self.assertEqual([p.mask for p in t],[65535,1]);self.assertEqual(t[1].payload,struct.pack('17b',-128,16,*([0]*15))+struct.pack('17b',127,-16,*([0]*15)))
        self.assertEqual(run(x,w,transport),[-255*i for i in range(17)])
    def test_reject(self):
        for x,w in [([],[[1]]),([1],[]),([1],[[1,2]]),([128],[[1]]),([1],[[128]]),([1.2],[[1]])]:
            with self.assertRaises((ValueError,TypeError)):run(x,w,transport)
        for raw in [b'',bytes(63),bytes(65),struct.pack('<16i',0,1,*([0]*14)),struct.pack('<16i',16385,*([0]*15))]:
            with self.assertRaises(ValueError):run([1],[[1]],lambda t:raw)
        with self.assertRaises(TimeoutError):run([1],[[1]],lambda t:(_ for _ in ()).throw(TimeoutError()))
if __name__=='__main__':unittest.main(verbosity=2)
