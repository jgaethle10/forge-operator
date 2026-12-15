import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {compileEvidenceVisual} from './evidence-visual-batch.mjs';
const cases=JSON.parse(fs.readFileSync(new URL('./evidence-visual-examples.json',import.meta.url),'utf8'));
test('all three source-backed candidates compile into existing Fallen stage schema',()=>{
 for(const p of cases){const a=compileEvidenceVisual(p);assert.equal(a.stage.schema,'evercraft.fallen.visual-stage.v1');assert.equal(a.stage.width,1080);assert.equal(a.receipt.publication_authority,false);assert.equal(a.receipt.rendered,false);assert.equal(a.stage.layers.some(x=>x.id==='limit'&&x.text.includes(p.limitation)),true);assert.deepEqual(a,compileEvidenceVisual(p));for(const l of a.stage.layers)assert.ok(l.x>=0&&l.y>=0&&l.x+l.width<=1080&&l.y+l.height<=1920);}
});
test('unknown evidence, missing limitation and nonfinite values are held',()=>{
 for(const change of [p=>p.metrics[0].sourceRefs=['missing'],p=>p.limitation='',p=>p.metrics[0].value=Infinity,p=>p.metrics[0].evidenceState='certified',p=>p.sources[0].url='http://example.com']){const p=structuredClone(cases[0]);change(p);assert.throws(()=>compileEvidenceVisual(p));}
});
test('no accidental publication authority or silently truncated metric rows',()=>{const p=structuredClone(cases[1]);p.metrics.push({...p.metrics[0],id:'extra'});assert.throws(()=>compileEvidenceVisual(p),/metric_count/);});

test('metric-only fixtures never acquire production eligibility',()=>{
  for(const packet of cases){const result=compileEvidenceVisual(packet);assert.equal(result.receipt.classification,'internal_test_fixture');assert.equal(result.receipt.production_grade,'rejected');assert.ok(result.productionBeat.visuals.some(v=>v.kind==='test_fixture'));assert.equal(result.receipt.publication_authority,false);}
});
