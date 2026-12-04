import test from 'node:test';import assert from 'node:assert/strict';
import {createRecoveryCase} from '../systemia/findmypart/recovery-engine.mjs';
import {ingestProviderResults} from '../systemia/findmypart/provider-ingest.mjs';
test('approved supplier result is traceable but cannot claim verified fitment',()=>{
 const initial=createRecoveryCase({description:'Broken washer drive gear'});
 const out=ingestProviderResults(initial,{id:'fixture-catalog',approved:true},[
  {track:'original',url:'https://example.org/washer-part',description:'Catalog lists replacement gear',claimed_available:true,claimed_compatible:true}
 ]);
 assert.equal(out.receipt.accepted.length,1);
 assert.equal(out.recovery.source_count,1);
 const candidate=out.recovery.tracks[0].candidates[0];
 assert.equal(candidate.fitment,'unverified');assert.equal(candidate.availability,'unverified');
 assert.equal(out.receipt.externally_verified,false);
 assert.equal(initial.source_count,0);
});
test('unapproved providers are rejected; invalid items are quarantined',()=>{
 const r=createRecoveryCase({description:'Lost chainsaw clutch'});
 assert.throws(()=>ingestProviderResults(r,{id:'unknown',approved:false},[]),/approved/);
 const x=ingestProviderResults(r,{id:'fixture-cad',approved:true},[
  {track:'cad_fabrication',url:'http://localhost/internal',description:'Private address'},
  {track:'cad_fabrication',url:'https://example.org/stl',description:'Possible CAD model'},
  {track:'cad_fabrication',url:'https://example.org/stl',description:'Duplicate model'}
 ]);
 assert.equal(x.receipt.accepted.length,1);assert.equal(x.receipt.rejected.length,2);
 assert.equal(x.recovery.tracks.find(t=>t.type==='cad_fabrication').candidates[0].manufacturability,'unverified');
});

test('reviewed public archive query creates only unverified document leads',async()=>{
 const {discoverArchiveMetadata}=await import('../systemia/findmypart/archive-discovery.mjs');
 const r=createRecoveryCase({description:'Synthetic washer gear',references:[{kind:'photo',reference:'private-upload-id'}]});
 let seen;
 const out=await discoverArchiveMetadata({recovery:r,terms:['FixtureCo','ABC-123','service manual'],publicTermsReviewed:true,fetchImpl:async(url,opts)=>{
  seen=new URL(url);assert.equal(seen.hostname,'archive.org');assert.equal(seen.pathname,'/advancedsearch.php');
  assert.equal(opts.redirect,'error');assert.equal(opts.method,'GET');
  assert.doesNotMatch(seen.search,/private-upload-id/);
  return {ok:true,json:async()=>({response:{docs:[{identifier:'fixture-manual',title:'Fixture manual',mediatype:'texts'},{identifier:'fixture-manual',title:'Duplicate',mediatype:'texts'},{identifier:'../bad',title:'Bad path',mediatype:'texts'}]}})};
 }});
 assert.equal(out.receipt.state,'metadata_review_required');assert.equal(out.receipt.returned,3);assert.equal(out.receipt.accepted,1);assert.equal(out.receipt.skipped,2);assert.equal(out.receipt.rights_verified,false);
 assert.equal(out.recovery.tracks[0].candidates[0].fitment,'unverified');assert.equal(out.recovery.tracks[0].candidates[0].availability,'unverified');assert.equal(out.recovery.fulfillment,'not_authorized');assert.equal(r.source_count,0);
});
test('archive request holds on missing explicit query review, VIN or query injection',async()=>{
 const {discoverArchiveMetadata}=await import('../systemia/findmypart/archive-discovery.mjs');
 const recovery=createRecoveryCase({description:'Synthetic part'});
 let calls=0;const fetchImpl=async()=>{calls++;throw Error('unexpected call')};
 await assert.rejects(discoverArchiveMetadata({recovery,terms:['FixtureCo','model'],fetchImpl}),/review_required/);
 for(const terms of [['FixtureCo','1HGCM82633A004352'],['FixtureCo','name@example.invalid'],['FixtureCo','" OR *:*']]){
  await assert.rejects(discoverArchiveMetadata({recovery,terms,publicTermsReviewed:true,fetchImpl}),/invalid_public_product_term/);
 }
 assert.equal(calls,0);
});
test('archive unavailable and malformed results do not imply zero sources or complete search',async()=>{
 const {discoverArchiveMetadata}=await import('../systemia/findmypart/archive-discovery.mjs');
 const recovery=createRecoveryCase({description:'Synthetic part'});const terms=['FixtureCo','model'];
 for(const fetchImpl of [async()=>{throw Error('timeout')},async()=>({ok:false}),async()=>({ok:true,json:async()=>({response:{}})}),async()=>({ok:true,json:async()=>({response:{docs:Array(9).fill({})}})})]){
  const out=await discoverArchiveMetadata({recovery,terms,publicTermsReviewed:true,fetchImpl});
  assert.equal(out.receipt.state,'held');assert.equal(out.receipt.returned,null);assert.equal(out.receipt.full_search_verified,false);assert.equal(out.recovery,recovery);
 }
});
test('empty archive result is only a bounded metadata query, not market absence',async()=>{
 const {discoverArchiveMetadata}=await import('../systemia/findmypart/archive-discovery.mjs');
 const recovery=createRecoveryCase({description:'Synthetic part'});
 const out=await discoverArchiveMetadata({recovery,terms:['FixtureCo','model'],publicTermsReviewed:true,fetchImpl:async()=>({ok:true,json:async()=>({response:{docs:[]}})})});
 assert.equal(out.receipt.state,'no_metadata_returned');assert.equal(out.receipt.returned,0);assert.equal(out.receipt.full_search_verified,false);
 assert.equal(out.recovery.source_count,0);
});
