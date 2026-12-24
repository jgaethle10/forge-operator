import test from 'node:test';
import assert from 'node:assert/strict';
import {rows,analyze} from '../systemia/earth-pulse/epsci-003-seattle-harmonics.mjs';
test('Seattle published constituent inventory',()=>{const r=analyze(rows);assert.equal(r.table_rows,37);assert.equal(r.nonzero_constituents,34)});
test('fixed frequency variance decomposition',()=>{const r=analyze(rows);assert.ok(Math.abs(r.four_constituent_asymptotic_variance_share-.9363497949201484)<1e-12);assert.ok(r.omitted_asymptotic_rms_m<r.full_asymptotic_rms_m)});
test('lunar-solar and diurnal beat periods',()=>{const r=analyze(rows);assert.ok(Math.abs(r.semidiurnal_beat_days-14.765)<.01);assert.ok(Math.abs(r.diurnal_beat_days-13.661)<.01)});
test('incomplete and duplicate tables rejected',()=>{assert.throws(()=>analyze(rows.slice(1)));assert.throws(()=>analyze([...rows.slice(0,-1),rows[0]]))});
