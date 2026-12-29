import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {EvercraftPassport} from '../passport/passport.mjs';
import {EvercraftContextFabric} from '../context-fabric/fabric.mjs';
import {readCandidateRoster} from './superteam-roster-preview.mjs';
import {bindPublicCandidateMemory,projectPacket} from './superteam-candidate-memory.mjs';
const sha=s=>'sha256:'+createHash('sha256').update(s).digest('hex');
function setup(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'candidate-memory-test-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const passportStateDir=path.join(root,'passport'),contextStateDir=path.join(root,'context');
 const passport=new EvercraftPassport({stateDir:passportStateDir});
 const actor='fixture:writer';
 const now=Date.now();
 passport.issueGrant({grant_id:'fixture-writer',idempotency_key:'fixture-writer',subject_ref:actor,issuer_ref:'fixture:authority',product:'evercraft-context',scopes:['context.write.public','context.write.private'],starts_at:new Date(now-86400000).toISOString(),ends_at:new Date(now+86400000).toISOString(),authority_state:'verified_identity_authority',authority_receipt_ref:'fixture:identity'});
 const fabric=new EvercraftContextFabric({stateDir:contextStateDir,passportStateDir,authorizationClock:()=>new Date()});
 function ingest(id,overrides={}){
  return fabric.ingestRecord({idempotency_key:'fixture:'+id,record_id:id,actor_ref:actor,namespace:'public',kind:'fixture',title:'Synthetic research note',text:'A synthetic research model has uncertain assumptions.',evidence_state:'modeled',content_trust_state:'derived_summary',visibility:'public',source_ref:'fixture:research:'+id,observed_at:new Date(now-1000).toISOString(),...overrides});
 }
 function bind(agentId='leiland',overrides={}){
  return bindPublicCandidateMemory({contextStateDir,passportStateDir,agentId,objective:'Review the synthetic research note.',query:'research',namespaces:['public'],...overrides});
 }
 return {fabric,ingest,bind,root};
}
test('all 28 candidate IDs bind to bounded actual Context Fabric public retrieval',t=>{
 const {ingest,bind}=setup(t);ingest('fixture-public');
 for(const p of readCandidateRoster().profiles){
  const {draft,receipt}=bind(p.agent_id);assert.equal(draft.agent_id,p.agent_id);assert.equal(receipt.record_count,1);
  assert.ok(draft.input.includes('context:fixture-public'));assert.equal(draft.execution_authorized,false);assert.equal(draft.memory_retrieval_verified,false);
  assert.equal(receipt.private_candidate_identity_bound,false);assert.equal(receipt.memory_write_performed,false);
  const {receipt_hash,...body}=receipt;assert.equal(receipt_hash,sha(JSON.stringify(body)));assert.equal(receipt.input_sha256,draft.input_sha256);
 }
});
test('private record is excluded even when its namespace is requested',t=>{
 const {ingest,bind}=setup(t);ingest('fixture-public');ingest('fixture-private',{namespace:'private',visibility:'internal',text:'research PRIVATE FIXTURE DO NOT RETURN'});
 const {draft,receipt}=bind('hudson',{namespaces:['public','private']});
 assert.equal(receipt.record_count,1);assert.ok(!JSON.stringify({draft,receipt}).includes('PRIVATE FIXTURE DO NOT RETURN'));assert.ok(!JSON.stringify(receipt).includes('fixture-private'));
});
test('active conflict warning and evidence state survive projection',t=>{
 const {ingest,bind}=setup(t);
 ingest('fixture-a',{entity_ref:'fixture:model',predicate:'state',claim_value:'ready'});
 ingest('fixture-b',{entity_ref:'fixture:model',predicate:'state',claim_value:'held'});
 const {receipt,draft}=bind();
 assert.equal(receipt.conflict_warning_count,2);assert.ok(draft.input.includes('active_conflict_present'));assert.equal(receipt.record_metadata[0].evidence_state,'modeled');assert.equal(receipt.source_truth_verified,false);
});
test('actual receipt tamper and nonanonymous packet fail closed',t=>{
 const {fabric,ingest}=setup(t);ingest('fixture-public');
 const at=new Date().toISOString(),query='research',namespaces=['public'];
 const scope={at,query,namespaces},packet=fabric.query({...scope,actor_ref:null,max_results:6,max_chars:6000,include_history:false});
 assert.equal(projectPacket(packet,scope).records.length,1);
 assert.throws(()=>projectPacket({...packet,receipt_hash:'wrong'},scope),/context_packet_binding_failure/);
 const {receipt_hash,...body}=packet;body.actor_ref='fixture:writer';
 assert.throws(()=>projectPacket({...body,receipt_hash:sha(JSON.stringify(body))},scope),/context_packet_binding_failure/);
});
test('oversized excerpts stay bounded and indicate truncation',t=>{
 const {ingest,bind}=setup(t);ingest('fixture-long',{text:'research '+('x'.repeat(8000))});
 const {receipt,draft}=bind();
 assert.equal(receipt.record_count,1);assert.equal(receipt.record_metadata[0].source_excerpt_differs_from_full_content_hash,true);
 assert.ok(draft.input.includes('possibly truncated'));
});
test('empty retrieval is explicit and malformed scopes denied',t=>{
 const {bind}=setup(t);const {receipt}=bind('aiden',{query:'nonexistent'});assert.equal(receipt.record_count,0);
 assert.throws(()=>bind('aiden',{namespaces:[]}),/invalid_memory_scope/);
 assert.throws(()=>bind('aiden',{namespaces:['*']}),/invalid_memory_scope/);
 assert.throws(()=>bind('unknown'),/unknown_or_ambiguous_identity/);
});
test('read-only binding leaves the actual stored records unchanged',t=>{
 const {root,ingest,bind}=setup(t);ingest('fixture-public');const file=path.join(root,'context','records.jsonl');const before=fs.readFileSync(file);bind();assert.deepEqual(fs.readFileSync(file),before);
});


test('public projection uses its own digest and rechecks the evidence validity window',t=>{
 const {fabric,ingest}=setup(t);ingest('fixture-public');
 const at=new Date().toISOString(),query='research',namespaces=['public'];
 const scope={at,query,namespaces},packet=fabric.query({...scope,actor_ref:null,max_results:6,max_chars:6000,include_history:false});
 const {receipt_hash,...body}=packet;
 const seal=value=>{const updated={...value,context_chars:value.results.reduce((sum,r)=>sum+JSON.stringify(r).length,0)};return {...updated,receipt_hash:sha(JSON.stringify(updated))};};
 const altered={...body,results:body.results.map(r=>({...r,snippet:'changed'}))};
 // A caller-supplied verifier must not substitute for the internal hash.
 assert.throws(()=>projectPacket({...altered,receipt_hash},scope,()=>receipt_hash),/context_packet_binding_failure/);
 const withValidity=patch=>seal({...body,results:body.results.map(r=>({...r,...patch}))});
 assert.equal(projectPacket(withValidity({valid_from:at}),scope).records.length,1);
 for(const patch of [{valid_to:at},{valid_from:new Date(Date.parse(at)+1000).toISOString()},{valid_from:'invalid'},{valid_to:'invalid'},{valid_from:undefined}]){
  assert.throws(()=>projectPacket(withValidity(patch),scope),/invalid_context_validity/);
 }
 assert.throws(()=>projectPacket(seal({...body,query_persisted:true}),scope),/context_packet_binding_failure/);
 assert.throws(()=>projectPacket(seal({...body,evidence_states:['observed']}),scope),/context_packet_binding_failure/);
});

test('public projection rechecks lexical retrieval mode and serialized context budget',t=>{
 const {fabric,ingest}=setup(t);ingest('fixture-public');
 const at=new Date().toISOString(),query='research',namespaces=['public'];
 const scope={at,query,namespaces},packet=fabric.query({...scope,actor_ref:null,max_results:6,max_chars:6000,include_history:false});
 const {receipt_hash,...body}=packet;
 const seal=value=>({...value,receipt_hash:sha(JSON.stringify(value))});
 assert.equal(projectPacket(packet,scope).records.length,1);
 for(const patch of [{retrieval_mode:'unknown'},{semantic_embedding_used:true},{context_chars:0},{context_chars:body.context_chars+1},{context_chars:-1},{context_chars:6001}]){
  assert.throws(()=>projectPacket(seal({...body,...patch}),scope),/context_packet_binding_failure/);
 }
 const oversized={...body,results:body.results.map(r=>({...r,snippet:'x'.repeat(6001)}))};
 oversized.context_chars=oversized.results.reduce((sum,r)=>sum+JSON.stringify(r).length,0);
 assert.throws(()=>projectPacket(seal(oversized),scope),/context_packet_binding_failure/);
});
