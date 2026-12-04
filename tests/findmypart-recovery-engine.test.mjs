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

test('resolution review preserves all recovery paths and missing identity',()=>{
 const r=createRecoveryCase({description:'Unknown old gear'});
 const plan=summarizeRecovery(r).resolution_review;
 assert.equal(plan.routes.length,6);
 assert.equal(plan.next_action,'collect_identity_evidence');
 assert.ok(plan.routes.every(x=>x.state==='identity_review_required'&&x.search_exhausted===false&&x.execution_authorized===false));
 assert.equal(plan.resolved,false);
});
test('technical evidence is a review lead, not an exhausted or resolved search',()=>{
 let r=createRecoveryCase({description:'Washer gear',identity_profile:'appliance',identity_fields:{manufacturer:'FixtureCo',model_number:'T-10'}});
 assert.equal(summarizeRecovery(r).resolution_review.next_action,'research_original_and_alternative_routes');
 r=addRecoveryEvidence(r,{track:'interchange',url:'https://example.org/catalog',claim:'Possible documented replacement'});
 const plan=summarizeRecovery(r).resolution_review;
 assert.equal(plan.next_action,'review_candidate_evidence');
 assert.equal(plan.routes.find(x=>x.track==='interchange').state,'candidate_evidence_review');
 assert.ok(plan.routes.find(x=>x.track==='interchange').required_review.includes('documented_cross_reference'));
 assert.ok(plan.routes.find(x=>x.track==='salvage').required_review.includes('condition_inspection'));
 assert.ok(plan.routes.find(x=>x.track==='cad_fabrication').required_review.includes('functional_requirements'));
 assert.equal(plan.routes.find(x=>x.track==='original').state,'research_needed');
 assert.equal(plan.purchase_authorized,false);
 assert.equal(plan.fabrication_authorized,false);
});
test('safety-critical part requires qualified review before all alternatives',()=>{
 const r=createRecoveryCase({description:'Replacement brake assembly',identity_profile:'automotive',identity_fields:{year:2001,make:'FixtureCo',model:'T',position:'front'}});
 const plan=summarizeRecovery(r).resolution_review;
 assert.equal(plan.next_action,'qualified_safety_review');
 assert.ok(plan.routes.every(x=>x.state==='safety_review_required'&&x.required_review.includes('qualified_safety_review')));
 assert.equal(plan.publication_authorized,false);
});
test('malformed or missing resolution routes are rejected',()=>{
 const r=createRecoveryCase({description:'Old gear'});
 r.tracks.pop();
 assert.throws(()=>summarizeRecovery(r),/invalid_resolution_tracks/);
});
test('vendor outcome statistic uses reviewed completed orders only',async()=>{
 const {summarizeVendorOutcomes}=await import('../systemia/findmypart/resolution-review.mjs');
 const vendorKey='fixture-vendor';
 const outcomes=['delivered_as_ordered','delivered_as_ordered','failed','unresolved'].map((outcome,i)=>({vendor_key:vendorKey,order_key:'o'+i,outcome}));
 const r=summarizeVendorOutcomes({vendorKey,outcomes,coverageReviewed:true});
 assert.equal(r.completed_outcomes,3);
 assert.equal(r.unresolved,1);
 assert.equal(r.observed_success_rate,2/3);
 assert.ok(r.wilson_lower_95>0&&r.wilson_lower_95<r.observed_success_rate);
 assert.equal(r.independent_verification,false);
 assert.equal(r.purchase_authorized,false);
});
test('vendor unknown coverage or no completed orders never becomes a score',async()=>{
 const {summarizeVendorOutcomes}=await import('../systemia/findmypart/resolution-review.mjs');
 const vendorKey='fixture-vendor';
 assert.equal(summarizeVendorOutcomes({vendorKey,outcomes:[{vendor_key:vendorKey,order_key:'o1',outcome:'delivered_as_ordered'}]}).observed_success_rate,null);
 const r=summarizeVendorOutcomes({vendorKey,outcomes:[{vendor_key:vendorKey,order_key:'o1',outcome:'unresolved'}],coverageReviewed:true});
 assert.equal(r.observed_success_rate,null);
 assert.equal(r.wilson_lower_95,null);
});
test('vendor mismatched and duplicate outcome identity fail closed',async()=>{
 const {summarizeVendorOutcomes}=await import('../systemia/findmypart/resolution-review.mjs');
 const vendorKey='fixture-vendor',row={vendor_key:vendorKey,order_key:'o1',outcome:'failed'};
 assert.throws(()=>summarizeVendorOutcomes({vendorKey,outcomes:[row,row],coverageReviewed:true}),/invalid_or_duplicate/);
 assert.throws(()=>summarizeVendorOutcomes({vendorKey,outcomes:[{...row,vendor_key:'different-vendor'}]}),/invalid_or_duplicate/);
});
