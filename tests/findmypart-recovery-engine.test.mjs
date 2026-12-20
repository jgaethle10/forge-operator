import test from 'node:test';import assert from 'node:assert/strict';
import {createRecoveryCase,addRecoveryEvidence,summarizeRecovery,recordRecoveryTrackReview,buildRecoveryReviewMatrix} from '../systemia/findmypart/recovery-engine.mjs';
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
