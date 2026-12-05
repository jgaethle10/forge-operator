"""Phase 04: synthetic passive resistor lattice (not material measurements or a modem).
Requires Python 3 and NumPy. No hardware, network access, or physical units.
Bond occupation is a toy topology parameter, NOT carbon concentration.
Each occupied bond has unit conductance; electrodes are idealized boundaries.
"""
import json
import unittest
from collections import deque
import numpy as np

N = 8
TRIALS = 100
SEED = 270304

def lattice(n, rng, ph, pv):
    return [(i*n+j,i*n+j+1) for i in range(n) for j in range(n-1) if rng.random()<ph] + [(i*n+j,(i+1)*n+j) for i in range(n-1) for j in range(n) if rng.random()<pv]

def conductance(n, edges, direction='x'):
    """Solve Kirchhoff equations with 1 and 0 normalized boundary potentials."""
    if direction not in ('x','y') or n<2: raise ValueError('invalid lattice')
    axis = (lambda k:k%n) if direction=='x' else (lambda k:k//n)
    hi={k for k in range(n*n) if axis(k)==0}
    lo={k for k in range(n*n) if axis(k)==n-1}
    adj=[set() for _ in range(n*n)]
    for a,b in edges:
        if not (0<=a<n*n and 0<=b<n*n) or a==b: raise ValueError('invalid edge')
        adj[a].add(b);adj[b].add(a)
    def reachable(start):
        seen=set(start); q=deque(start)
        while q:
            for v in adj[q.popleft()]-seen: seen.add(v);q.append(v)
        return seen
    if not (reachable(hi)&lo): return 0.0
    active=reachable(hi|lo)
    inner=sorted(active-hi-lo); ids={k:i for i,k in enumerate(inner)}
    A=np.zeros((len(inner),len(inner))); rhs=np.zeros(len(inner))
    for k,i in ids.items():
        A[i,i]=len(adj[k])
        for v in adj[k]:
            if v in ids:A[i,ids[v]]-=1
            elif v in hi:rhs[i]+=1
    sol=np.linalg.solve(A,rhs) if inner else []
    potential=lambda k: 1.0 if k in hi else 0.0 if k in lo else sol[ids[k]]
    return max(0.,sum(1-potential(v) for k in hi for v in adj[k]))

def experiment():
    rng=np.random.default_rng(SEED); rows=[]
    for name,ph,pv in [('sparse',.25,.25),('intermediate',.5,.5),('dense',.75,.75),('directional',.8,.3)]:
        vals=np.array([[conductance(N,e,d) for d in ('x','y')] for e in (lattice(N,rng,ph,pv) for _ in range(TRIALS))])
        rows.append(dict(case=name,p_horizontal=ph,p_vertical=pv,trials=TRIALS,x_spans=int(sum(vals[:,0]>1e-9)),y_spans=int(sum(vals[:,1]>1e-9)),mean_g_x=round(float(vals[:,0].mean()),6),mean_g_y=round(float(vals[:,1].mean()),6)))
    return dict(seed=SEED,lattice_size=N,units='normalized; not measured',results=rows)

class Tests(unittest.TestCase):
    def test_empty(self): self.assertEqual(conductance(3,[]),0)
    def test_single_series(self): self.assertAlmostEqual(conductance(3,[(0,1),(1,2)]),.5)
    def test_parallel(self): self.assertAlmostEqual(conductance(3,[(0,1),(1,2),(3,4),(4,5)]),1)
    def test_full(self): self.assertAlmostEqual(conductance(4,lattice(4,np.random.default_rng(1),1,1)),4/3)
    def test_direction(self): self.assertEqual(conductance(3,[(0,1),(1,2)],'y'),0)
    def test_island(self): self.assertAlmostEqual(conductance(3,[(0,1),(1,2),(6,7)]),.5)
    def test_duplicate(self): self.assertAlmostEqual(conductance(3,[(0,1),(1,2),(0,1)]),.5)
    def test_monotonic(self):
        r=np.random.default_rng(22)
        for _ in range(20):
            a=lattice(5,r,.5,.5);b=a+lattice(5,r,.5,.5)
            for d in ('x','y'):self.assertGreaterEqual(conductance(5,b,d)+1e-9,conductance(5,a,d))
    def test_reproducible(self): self.assertEqual(lattice(8,np.random.default_rng(2),.5,.5),lattice(8,np.random.default_rng(2),.5,.5))
    def test_invalid(self):
        with self.assertRaises(ValueError):conductance(3,[(0,9)])

if __name__=='__main__':
    result=unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(Tests))
    if not result.wasSuccessful():raise SystemExit(1)
    print(json.dumps(experiment(),indent=2))
