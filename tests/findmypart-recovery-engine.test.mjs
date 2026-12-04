import test from 'node:test';import assert from 'node:assert/strict';
import {createRecoveryCase,addRecoveryEvidence,summarizeRecovery} from '../systemia/findmypart/recovery-engine.mjs';
test('universal recovery case can be created from descriptions or evidence',()=>{
 const caseA=createRecoveryCase({description:'Broken gear',equipment:'1994 washing machine'});
 assert.equal(caseA.tracks.length,6);assert.equal(caseA.source_count,0);
 assert.equal(summarizeRecovery(caseA).outcome,'no_search_completed');
 const caseB=createRecoveryCase({references:[{kind:'photo',reference:'private-upload-id',label:'Broken pulley photo'}]});
 assert.equal(caseB.references[0].kind,'photo');
 assert.throws(()=>createRecoveryCase({}));
});
test('evidence creates candidate leads without implied compatibility',()=>{
 let r=createRecoveryCase({description:'Discontinued chainsaw clutch drum'});
 r=addRecoveryEvidence(r,{track:'cad_fabrication',url:'https://example.org/model/123',claim:'Model claims compatible geometry'});
 assert.equal(r.source_count,1);
 assert.equal(r.tracks.find(x=>x.type==='cad_fabrication').candidates[0].manufacturability,'unverified');
 assert.equal(summarizeRecovery(r).outcome,'unverified_leads_for_review');
 assert.throws(()=>addRecoveryEvidence(r,{track:'cad_fabrication',url:'https://example.org/model/123',claim:'Duplicate claim'}));
});
test('safety-critical parts require review; private sources are rejected',()=>{
 const r=createRecoveryCase({description:'Replacement brake component',equipment:'Car'});
 assert.equal(r.safety.review_required,true);
 assert.throws(()=>addRecoveryEvidence(r,{track:'engineered_substitute',url:'http://127.0.0.1/test',claim:'unverified part'}));
});

test('appliance identity review asks for missing model evidence without certifying fitment',()=>{
 const r=createRecoveryCase({description:'Broken washer gear',identity_profile:'appliance',identity_fields:{manufacturer:'FixtureCo',model_number:'unknown'}});
 assert.equal(r.identity_review.profile,'appliance');
 assert.deepEqual(r.identity_review.missing_fields,['model_number']);
 assert.equal(r.identity_review.state,'identity_evidence_needed');
 assert.equal(r.identity_review.fitment_verified,false);
});
test('complete engine identity remains unverified and does not enable fulfillment',()=>{
 let r=createRecoveryCase({description:'Obsolete recoil assembly',identity_profile:'small_engine',identity_fields:{manufacturer:'FixtureCo',model_type_code:'TEST-123'}});
 assert.equal(r.identity_review.state,'identity_fields_supplied_unverified');
 assert.equal(r.identity_review.identity_verified,false);
 assert.equal(r.identity_review.purchase_authorized,false);
 assert.equal(r.fulfillment,'not_authorized');
 r=addRecoveryEvidence(r,{track:'original',url:'https://example.org/test-catalog',claim:'Catalog offers a candidate replacement'});
 assert.equal(summarizeRecovery(r).identity_review.fitment_verified,false);
 assert.equal(r.tracks[0].candidates[0].fitment,'unverified');
 assert.ok(!JSON.stringify(r.identity_review).includes('TEST-123'));
});
test('automotive identity rejects malformed and inherited fields',()=>{
 const fields=Object.create({make:'Inherited'});
 Object.assign(fields,{year:'unknown',model:'Test',position:{side:'left'}});
 const r=createRecoveryCase({description:'Old car trim',identity_profile:'automotive',identity_fields:fields});
 assert.deepEqual(r.identity_review.missing_fields,['year','make','position']);
});
test('unknown and prototype profile names cannot waive identity review',()=>{
 for(const profile of [undefined,'other','constructor','__proto__']){
  const r=createRecoveryCase({description:'Unidentified antique gear',identity_profile:profile});
  assert.equal(r.identity_review.state,'profile_review_required');
  assert.equal(r.identity_review.identity_verified,false);
 }
});
test('marine review does not echo supplied serial identifier',()=>{
 const r=createRecoveryCase({description:'Obsolete marine bracket',identity_profile:'marine',identity_fields:{manufacturer:'FixtureCo',drive_family:'TEST',serial_number:'SYNTHETIC-SERIAL-001'}});
 assert.equal(r.identity_review.state,'identity_fields_supplied_unverified');
 assert.ok(!JSON.stringify(r.identity_review).includes('SYNTHETIC-SERIAL-001'));
});
test('legacy case without structured identity review remains unknown',()=>{
 const r=createRecoveryCase({description:'Unknown part'});
 delete r.identity_review;
 assert.equal(summarizeRecovery(r).identity_review.state,'profile_review_required');
});
