import test from 'node:test';
import assert from 'node:assert/strict';
import {createRecoveryCase,addRecoveryEvidence} from '../systemia/findmypart/recovery-engine.mjs';
import {assessRecoveryPaths} from '../systemia/findmypart/recovery-path-assessment.mjs';
const base=createRecoveryCase({description:'Synthetic broken trim cover',equipment:'Fixture test'});
const evidence={track:'cad_fabrication',status:'leads_recorded',reviewed:true,note:'Synthetic design listing only',checked_at:'2026-12-04T08:00:00Z',sources:[{url:'https://example.test/model',description:'Synthetic model record',format:'STEP',license:'CC BY 4.0',license_url:'https://example.test/license'}]};
test('all six tracks present without pretending to have searched',()=>{
 const r=assessRecoveryPaths(base);
 assert.equal(r.paths.length,6);
 assert.equal(new Set(r.paths.map(x=>x.id)).size,6);
 assert.equal(r.all_tracks_researched,false);
 assert.equal(r.external_search_executed,false);
 assert.equal(r.verified_savings_cents,null);
 assert.ok(r.paths.every(x=>x.status==='pending'&&x.total_installed_cost_cents===null));
});
test('CAD evidence retains format and license claim but cannot authorize printing',()=>{
 const r=assessRecoveryPaths(base,{useClass:'non_pressure_cosmetic',reviewedObservations:[evidence]});
 const p=r.paths.find(x=>x.id==='cad_fabrication');
 assert.equal(p.status,'leads_recorded');
 assert.equal(p.evidence[0].format,'STEP');
 assert.equal(p.evidence[0].license_state,'rights_claim_requires_review');
 assert.equal(p.evidence[0].manufacturability_verified,false);
 assert.equal(p.fabrication.self_print,'not_authorized');
 assert.equal(r.production_authorized,false);
});
test('pressure, unknown and safety-critical uses preserve fabrication hold',()=>{
 for(const useClass of ['water_contact_or_pressure','unknown','safety_critical']){
  const r=assessRecoveryPaths(base,{useClass,reviewedObservations:[evidence]});
  assert.ok(r.paths.filter(x=>x.fabrication).every(x=>x.fabrication.safety_hold));
 }
});
test('unreviewed, source-free negative findings and local URLs rejected',()=>{
 assert.throws(()=>assessRecoveryPaths(base,{reviewedObservations:[{...evidence,reviewed:false}]}));
 assert.throws(()=>assessRecoveryPaths(base,{reviewedObservations:[{...evidence,status:'no_lead',sources:[]}]}));
 assert.throws(()=>assessRecoveryPaths(base,{reviewedObservations:[{...evidence,sources:[{url:'https://127.0.0.1/model',description:'Unsafe'}]}]}));
});
test('prior leads not erased by unsupported negative outcome',()=>{
 const r=addRecoveryEvidence(base,{track:'original',url:'https://example.test/part',claim:'Synthetic OEM reference'});
 assert.throws(()=>assessRecoveryPaths(r,{reviewedObservations:[{...evidence,track:'original',status:'no_lead'}]}));
 assert.equal(assessRecoveryPaths(r).paths.find(x=>x.id==='original').status,'leads_recorded');
});
