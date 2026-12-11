import test from 'node:test';
import assert from 'node:assert/strict';
import {selfTest,envelope,tidalTensor} from '../systemia/earth-pulse/epsci-005-tidal-scale.mjs';
test('EPSCI-005 nine physical and numerical sanity checks',()=>assert.equal(selfTest().length,9));
test('rounded orbital-envelope benchmark remains explicitly approximate',()=>{const r=envelope();assert.equal(r.rows.length,7);assert.ok(Math.abs(r.combined_percent_of_weak_lunar_tidal_scale-0.009257994275657835)<1e-12);assert.match(r.model,/no dated ephemerides/);});
test('arbitrary orientation yields symmetric trace-free tensor',()=>{const t=tidalTensor(4902.8,[123000,200000,300000]);assert.ok(Math.abs(t[0][0]+t[1][1]+t[2][2])<1e-24);for(let i=0;i<3;i++)for(let j=0;j<3;j++)assert.ok(Math.abs(t[i][j]-t[j][i])<1e-24);});
