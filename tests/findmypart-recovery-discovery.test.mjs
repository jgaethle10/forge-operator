import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRecoveryQueries,discoverRecoverySources} from '../systemia/findmypart/recovery-discovery.mjs';
import {EDELBROCK_1406 as fixture} from '../systemia/findmypart/edelbrock-1406-benchmark.mjs';
import {createRecoveryCase,addRecoveryEvidence} from '../systemia/findmypart/recovery-engine.mjs';
import {assessRecoveryPaths} from '../systemia/findmypart/recovery-path-assessment.mjs';
test('all six searches use only reviewed public catalog identity',()=>{
 const q=buildRecoveryQueries(fixture.identity);
 assert.equal(q.length,6);
 assert.equal(new Set(q.map(x=>x.track)).size,6);
 assert.ok(q.every(x=>x.query.startsWith('Edelbrock 1406 ')));
 assert.throws(()=>buildRecoveryQueries({manufacturer:'private@example.test',partNumber:'1406'}));
});
test('approved adapter receives six bounded queries, errors and empty results remain explicit',async()=>{
 const calls=[];
 const adapter={id:'synthetic',search:async request=>{
  calls.push(request.query);
  if(calls.length===2)throw Error('synthetic failure');
  if(calls.length===3)return [];
  return [{url:'https://www.edelbrock.com/fixture',title:'Synthetic candidate'},{url:'http://invalid.com/',title:'Rejected'},{url:'https://127.0.0.1/',title:'Rejected'}];
 }};
 const r=await discoverRecoverySources(fixture.identity,{adapter,approvedProvider:{id:'synthetic',approved:true}});
 assert.equal(calls.length,6);
 assert.equal(r.results[1].status,'provider_failed');
 assert.equal(r.results[2].status,'no_accepted_results');
 assert.equal(r.source_count,4);
 assert.equal(r.verified_fitment,false);
 assert.equal(r.purchase_authorized,false);
 assert.ok(r.results.flatMap(x=>x.sources).every(x=>x.requires_review));
 await assert.rejects(()=>discoverRecoverySources(fixture.identity,{adapter,approvedProvider:{id:'synthetic',approved:false}}));
});
test('researched automotive benchmark uses canonical recovery model and holds fabrication',()=>{
 let c=createRecoveryCase({description:fixture.specification,equipment:'Edelbrock 1406'});
 for(const s of fixture.sources)c=addRecoveryEvidence(c,{...s,sourceType:'public_reference'});
 const r=assessRecoveryPaths(c,{useClass:fixture.use_class});
 assert.equal(r.paths.length,6);
 assert.equal(r.paths.find(x=>x.id==='cad_fabrication').fabrication.safety_hold,true);
 assert.equal(r.paths.find(x=>x.id==='engineered_substitute').status,'pending');
 assert.equal(r.all_tracks_researched,false);
 assert.equal(fixture.fabrication_authorized,false);
});
