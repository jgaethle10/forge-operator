import test from 'node:test';import assert from 'node:assert/strict';
import {createRecoveryCase,addRecoveryEvidence,summarizeRecovery,recordRecoveryTrackReview,buildRecoveryReviewMatrix,buildRecoveryReportDraft} from '../systemia/findmypart/recovery-engine.mjs';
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

const date='2026-12-20T05:00:00Z';
test('six paths distinguish bounded negative search, blocked and pending; no global absence claim',()=>{
 let r=createRecoveryCase({description:'Discontinued receiver knob'});
 const review={scope:'Manufacturer catalog for one receiver model',reviewedAt:date,nextAction:'Review another supplier catalog'};
 assert.throws(()=>recordRecoveryTrackReview(r,{...review,track:'original',disposition:'no_lead_in_scope'}));
 r=recordRecoveryTrackReview(r,{...review,track:'original',disposition:'no_lead_in_scope',searchSources:['https://example.org/catalog']});
 r=recordRecoveryTrackReview(r,{...review,track:'interchange',disposition:'blocked'});
 r=recordRecoveryTrackReview(r,{...review,track:'salvage',disposition:'pending'});
 const m=buildRecoveryReviewMatrix(r);
 assert.equal(m.tracks.length,6);
 assert.equal(m.tracks[0].disposition,'no_lead_in_scope');
 assert.equal(m.reported_track_reviews,2);
 assert.equal(m.all_tracks_have_reported_dispositions,false);
 assert.equal(m.fulfillment_authorized,false);
});
test('candidate evidence checks cannot assert verified fitment or fabrication',()=>{
 let r=createRecoveryCase({description:'Shower mixing valve component',equipment:'Hot water fixture'});
 assert.equal(r.safety.review_required,true);
 const url='https://example.org/model/1';
 r=addRecoveryEvidence(r,{track:'cad_fabrication',url,claim:'Fixture drawing may depict the component'});
 const review={track:'cad_fabrication',disposition:'leads_for_review',scope:'One candidate dimensioned drawing',reviewedAt:date,nextAction:'Obtain qualified engineering review'};
 assert.throws(()=>recordRecoveryTrackReview(r,{...review,checks:{dimensions:{state:'verified'}}}));
 assert.throws(()=>recordRecoveryTrackReview(r,{...review,checks:{dimensions:{state:'evidence_candidate',candidate_url:'https://example.org/unrecorded',note:'Unrecorded source'}}}));
 r=recordRecoveryTrackReview(r,{...review,checks:{dimensions:{state:'evidence_candidate',candidate_url:url,note:'Drawing contains dimensions; no measurement comparison yet'}}});
 const m=buildRecoveryReviewMatrix(r),row=m.tracks.find(x=>x.type==='cad_fabrication');
 assert.equal(row.requires_qualified_review,true);
 assert.equal(row.unresolved_check_count,6);
 assert.equal(row.fabrication_authorized,false);
 assert.equal(m.fitment_verified,false);
 assert.equal(m.manufacturability_verified,false);
});
test('adding a candidate invalidates a negative search or prior review',()=>{
 let r=createRecoveryCase({description:'Vintage radio knob'});
 r=recordRecoveryTrackReview(r,{track:'original',disposition:'no_lead_in_scope',scope:'One manufacturer catalog',reviewedAt:date,searchSources:['https://example.org/catalog'],nextAction:'Search another catalog'});
 r=addRecoveryEvidence(r,{track:'original',url:'https://example.org/part',claim:'Possible original part'});
 assert.equal(r.tracks[0].research_review,undefined);
 assert.equal(buildRecoveryReviewMatrix(r).tracks[0].disposition,'leads_recorded');
});
test('private reference, unsafe fabrication claims and incompatible disposition fail closed',()=>{
 const r=createRecoveryCase({description:'Unknown fixture'});
 const review={track:'original',disposition:'no_lead_in_scope',scope:'One source search',reviewedAt:date,nextAction:'Request additional evidence'};
 for(const url of ['https://127.0.0.1/a','https://[::1]/a','https://machine.local/a','https://169.254.169.254/a'])
 assert.throws(()=>recordRecoveryTrackReview(r,{...review,searchSources:[url]}));
 assert.throws(()=>recordRecoveryTrackReview(r,{...review,disposition:'leads_for_review',searchSources:[]}));
 const matrix=buildRecoveryReviewMatrix(r);
 assert.equal(matrix.tracks.find(x=>x.type==='cad_fabrication').requires_qualified_review,true);
});

function economicsFixture(){
 const url='https://example.org/part/1',scope='Restore the same documented fixture function';
 let r=createRecoveryCase({description:'Private fixture notes customer@example.test',equipment:'Unidentified shower fixture'});
 r=addRecoveryEvidence(r,{track:'original',url,claim:'Possible original replacement'});
 r=recordRecoveryTrackReview(r,{track:'original',disposition:'leads_for_review',scope:'Manufacturer catalog review',reviewedAt:date,nextAction:'Confirm part fitment'});
 const range=(low,high)=>({low,high});
 const components={part_or_service:range(10000,15000),shipping:range(1000,2000),labor:range(5000,8000),
  materials_and_adaptation:range(0,1000),tax_and_fees:range(1000,2000),removal_and_disposal:range(0,0)};
 const estimate={candidate_url:url,source_url:url,currency:'USD',basis:'operator_modeled',scope,
  observed_at:date,valid_until:'2026-12-27T05:00:00Z',components,downtime_hours:range(1,3)};
 const replacement={...estimate,source_url:'https://example.org/installer',components:{...components,part_or_service:range(50000,65000)},downtime_hours:range(4,8)};
 delete replacement.candidate_url;
 return {r,url,scope,estimate,replacement,range};
}
test('report compares complete same-scope reported installed cost ranges, not verified savings',()=>{
 const f=economicsFixture(),report=buildRecoveryReportDraft(f.r,{now:date,estimates:[{track:'original',candidate_url:f.url,estimate:f.estimate}],replacement:f.replacement,comparisonScope:f.scope});
 const row=report.tracks[0];
 assert.equal(report.tracks.length,6);
 assert.deepEqual(row.estimate.installed_total_minor,{low:17000,high:28000});
 assert.deepEqual(row.economics.conditional_difference_minor,{low:29000,high:61000});
 assert.deepEqual(row.economics.downtime_difference_hours,{low:1,high:7});
 assert.equal(row.economics.savings_verified,false);
 assert.equal(report.selected_solution,null);
 assert.equal(report.customer_delivery_authorized,false);
 assert.ok(!JSON.stringify(report).includes('customer@example.test'));
});
test('missing, stale, different currency or scope cost estimates never create a comparison',()=>{
 const f=economicsFixture();
 for(const [change,reason] of [
  [{components:{...f.estimate.components,labor:null}},'incomplete_installed_cost'],
  [{valid_until:date},'stale_estimate'],
  [{currency:'CAD'},'currency_mismatch'],
  [{scope:'Different installation assumptions'},'scope_not_matched']
 ]){
  const report=buildRecoveryReportDraft(f.r,{now:'2026-12-20T06:00:00Z',estimates:[{track:'original',candidate_url:f.url,estimate:{...f.estimate,...change}}],replacement:f.replacement,comparisonScope:f.scope});
  assert.equal(report.tracks[0].economics.reason,reason);
  assert.equal(report.tracks[0].economics.conditional_difference_minor,null);
  if(reason==='incomplete_installed_cost')assert.equal(report.tracks[0].estimate.installed_total_minor,null);
 }
});
test('no lead review, unbound candidate, invalid money and duplicate track are rejected',()=>{
 const f=economicsFixture(),entry={track:'original',candidate_url:f.url,estimate:f.estimate};
 assert.throws(()=>buildRecoveryReportDraft(f.r,{now:date,estimates:[entry,entry]}));
 assert.throws(()=>buildRecoveryReportDraft(f.r,{now:date,estimates:[{...entry,candidate_url:'https://example.org/other'}]}));
 assert.throws(()=>buildRecoveryReportDraft(f.r,{now:date,estimates:[{...entry,estimate:{...f.estimate,components:{...f.estimate.components,labor:{low:1.5,high:3}}}}]}));
 const revised=addRecoveryEvidence(f.r,{track:'original',url:'https://example.org/part/2',claim:'Another possible candidate'});
 assert.throws(()=>buildRecoveryReportDraft(revised,{now:date,estimates:[entry]}));
});
test('missing or entirely unknown costs are not represented as a free repair',()=>{
 const f=economicsFixture();
 const report=buildRecoveryReportDraft(f.r,{now:date,estimates:[{track:'original',candidate_url:f.url,estimate:{...f.estimate,components:{}}}]});
 assert.equal(report.tracks[0].estimate.known_subtotal_minor,null);
 assert.equal(report.tracks[0].estimate.installed_total_minor,null);
 assert.equal(report.tracks[0].estimate.missing_components.length,6);
 assert.equal(report.tracks[0].economics.status,'not_comparable');
 assert.equal(report.fabrication_authorized,false);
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
