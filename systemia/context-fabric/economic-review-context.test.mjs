import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {EvercraftPassport} from '../passport/passport.mjs';
import {EvercraftIntakeFabric} from '../intake-fabric/intake.mjs';
import {projectEconomicReview} from '../intake-fabric/economic-review-candidate.mjs';
import {EvercraftContextFabric} from './fabric.mjs';
const at='2026-09-27T18:00:00Z';
function stable(x){if(Array.isArray(x))return '['+x.map(stable).join(',')+']';if(x&&typeof x==='object')return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}';return JSON.stringify(x);}
function fixture(){const body={schema:'next-dollar.portfolio-admission.v30',portfolio:'synthetic-case',policy_digest:'a'.repeat(64),request:'review1',observed:1,sequence:1,previous_hash:'GENESIS',heads:{'synthetic-private-scope':{epoch:'b'.repeat(32),revision:1,revision_hash:'c'.repeat(64),status:'HOLD'}},issues:['synthetic refund hold'],status:'HOLD',payment_authorized:false,simulation_only:true};return {...body,decision_hash:createHash('sha256').update(stable(body)).digest('hex')};}
test('isolated economic hold stays quarantined and modeled evidence remains private in Context',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'economic-context-proof-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const passportStateDir=path.join(root,'passport'),stateDir=path.join(root,'context');
  const passport=new EvercraftPassport({stateDir:passportStateDir});
  function grant(actor,product,scopes){passport.issueGrant({grant_id:'grant_'+actor,idempotency_key:'grant:'+actor,subject_ref:actor,issuer_ref:'evercraft:identity-authority',product,scopes,starts_at:'2026-09-01T00:00:00Z',ends_at:'2026-10-31T00:00:00Z',authority_state:'verified_identity_authority',authority_receipt_ref:'identity:synthetic-test'});}
  grant('adapter:economic-test','evercraft-intake',['intake.write.agent']);
  grant('agent:economic-test-writer','evercraft-context',['context.write.economic-test']);
  grant('agent:economic-test-reader','evercraft-context',['context.read.economic-test']);
  const intake=new EvercraftIntakeFabric({stateDir:path.join(root,'intake'),passportStateDir});
  const receipt=fixture();
  const candidate=intake.ingest(projectEconomicReview({receipt,adapterActorRef:'adapter:economic-test',receivedAt:at}));
  assert.equal(candidate.state,'quarantined_candidate');
  assert.equal(candidate.candidate.execution_authority_granted,false);
  assert.equal(candidate.candidate.external_side_effects_authorized,false);
  const fabric=new EvercraftContextFabric({stateDir,passportStateDir,authorizationClock:()=>at});
  // Test fixture only: this is not a production adapter or a mission admission.
  const input={idempotency_key:'synthetic-economic:'+receipt.decision_hash,
    actor_ref:'agent:economic-test-writer',namespace:'economic-test',
    kind:'simulation_review',title:'Synthetic economic review hold',
    text:'Modeled refund hold. Not payment or execution authority.',
    tags:['synthetic','economic','hold'],evidence_state:'modeled',visibility:'internal',
    content_trust_state:'derived_summary',source_ref:candidate.candidate.content_ref,
    source_receipt_schema:receipt.schema,source_receipt_hash:'sha256:'+receipt.decision_hash,observed_at:at};
  assert.throws(()=>fabric.ingestRecord({...input,actor_ref:'agent:unauthorized'}),/context_write_not_authorized/);
  const saved=fabric.ingestRecord(input);
  assert.equal(saved.state,'recorded');
  assert.equal(fabric.ingestRecord(input).state,'duplicate');
  assert.throws(()=>fabric.ingestRecord({...input,actor_ref:'agent:unauthorized'}),/context_write_not_authorized/);
  const restarted=new EvercraftContextFabric({stateDir,passportStateDir,authorizationClock:()=>at});
  const q={query:'synthetic economic review',at};
  assert.equal(restarted.query(q).result_count,0);
  const result=restarted.query({...q,actor_ref:'agent:economic-test-reader'});
  assert.equal(result.result_count,1);
  assert.equal(result.results[0].evidence_state,'modeled');
  assert.equal(result.results[0].source_receipt_hash,'sha256:'+receipt.decision_hash);
  assert.equal(result.results[0].content_is_instruction,false);
  assert.equal(result.results[0].source_authority_inherited,false);
  assert.equal(JSON.stringify(result).includes('synthetic-private-scope'),false);
  assert.equal(restarted.query({...q,actor_ref:'agent:economic-test-reader',evidence_states:['observed']}).result_count,0);
});
