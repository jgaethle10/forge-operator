import test from 'node:test';
import assert from 'node:assert/strict';
import {mapAdvancementConsumers} from './one-body-consumer-impact.mjs';

const review={schema:'evercraft.one-body.advancement-review.v1',contribution_key:'research-method',
 base:'1'.repeat(40),head:'2'.repeat(40),installed_revision:'3'.repeat(40),
 files:[{path:'systemia/shared.mjs'},{path:'tests/proof.mjs'},{path:'research/unmapped.py'}],
 consumers:[{lane:'owner-review'}]};
const mesh={schema:'evercraft.capability-mesh.coverage.v1',summary:{public_product_count:2},
 products:[
  {product_key:'earthworks',lane_evidence:{context:[{ref:'systemia/shared.mjs',present:true}]}},
  {product_key:'unrelated',lane_evidence:{context:[{ref:'systemia/other.mjs',present:true}]}}
 ]};
const registry={schema:'evercraft.kaidance.company-lanes.v1',lanes:[
 {lane_key:'science-research',products:['earthworks'],source_files:['systemia/shared.mjs'],proof_tests:['tests/proof.mjs']},
 {lane_key:'education',products:['earthworks']},{lane_key:'unrelated-lane',products:['unrelated']}
]};
test('exact registry and mesh references identify relevant recipients, preserve declared recipients and surface gaps',()=>{
 const r=mapAdvancementConsumers({review,mesh,registry});
 assert.equal(r.status,'explicit_reference_review_ready');
 assert.deepEqual(r.recipients.map(x=>x.kind+':'+x.key),['lane:education','lane:owner-review','lane:science-research','product:earthworks']);
 const science=r.recipients.find(x=>x.key==='science-research');
 assert.deepEqual(science.matched_paths,['systemia/shared.mjs','tests/proof.mjs']);
 assert.deepEqual(science.reasons,['registered_product_membership','registered_source_or_proof_reference']);
 assert.deepEqual(r.unmapped_paths,['research/unmapped.py']);
 assert.equal(r.coverage_complete,false);
 assert.equal(r.live_adoption_verified,false);
 assert.ok(r.recipients.every(x=>!x.acknowledged&&!x.dispatch_authorized));
 const replay=mapAdvancementConsumers({review:{...review,installed_revision:'4'.repeat(40)},mesh,registry});
 assert.deepEqual(replay,r);
});
test('missing, malformed and ambiguous sources hold without invented routing',()=>{
 for(const opts of [
  {review,mesh:null,registry},
  {review,mesh:{...mesh,summary:{public_product_count:3}},registry},
  {review,mesh,registry:{...registry,lanes:[...registry.lanes,registry.lanes[0]]}},
  {review:{...review,files:[{path:'../unsafe'}]},mesh,registry}
 ]){
  const r=mapAdvancementConsumers(opts);
  assert.equal(r.status,'reference_review_held');
  assert.equal(r.recipients.length,0);
  assert.equal(r.execution_authority,false);
 }
});


import fs from 'node:fs';
import {renderCapabilityMesh} from '../capability-mesh/mesh.mjs';
import {fileURLToPath} from 'node:url';
test('actual shared gate contribution maps to existing core and product review recipients without authority',()=>{
 const root=fileURLToPath(new URL('../../',import.meta.url));
 const actualRegistry=JSON.parse(fs.readFileSync(new URL('../../registry/kaidance-company-lanes.v1.json',import.meta.url),'utf8'));
 const core=actualRegistry.lanes.find(x=>x.lane_key==='systemia-core');
 assert.equal(core.mode,'observe_existing_workflows');assert.equal(core.cadence_seconds,300);
 const gatePaths=['systemia/execution-gate/gate.mjs','systemia/execution-gate/gate.test.mjs'];
 const actualReview={schema:'evercraft.one-body.advancement-review.v1',contribution_key:'execution-gate-recovery',base:'0496ddbbf00599325e7799f6b47994009160d832',head:'b814fcc785e27b69bfd07b4d7236b3aa16985910',files:gatePaths.map(path=>({path})),consumers:[]};
 const result=mapAdvancementConsumers({review:actualReview,mesh:renderCapabilityMesh(root),registry:actualRegistry});
 assert.equal(result.status,'explicit_reference_review_ready');
 for(const [kind,key] of [['lane','systemia-core'],['lane','energy-infrastructure'],['product','aliev']]){
  const row=result.recipients.find(x=>x.kind===kind&&x.key===key);
  assert.ok(row,key);assert.deepEqual(row.matched_paths,gatePaths);
 }
 assert.deepEqual(result.unmapped_paths,[]);
 assert.equal(result.coverage_complete,false);assert.equal(result.live_adoption_verified,false);
 assert.equal(result.execution_authority,false);assert.ok(result.recipients.every(x=>!x.acknowledged&&!x.dispatch_authorized));
});
