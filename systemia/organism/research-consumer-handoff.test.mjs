import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash,generateKeyPairSync} from 'node:crypto';
import {createAttestationPayload,signAttestation} from '../lineage/signatures.mjs';
import os from 'node:os';
import path from 'node:path';
import {EvercraftIntakeFabric} from '../intake-fabric/intake.mjs';
import {EvercraftPassport} from '../passport/passport.mjs';
import {EvercraftContextFabric} from '../context-fabric/fabric.mjs';
import {planResearchHandoff, observeResearchContext, stageResearchReviews, observeResearchDisposition} from './research-consumer-handoff.mjs';
const registry=JSON.parse(fs.readFileSync(new URL('../../registry/kaidance-company-lanes.v1.json',import.meta.url),'utf8'));
const catalog=JSON.parse(fs.readFileSync(new URL('../../registry/catalog.json',import.meta.url),'utf8'));
const receipt={receipt_sha256:'a'.repeat(64),artifact_sha256:'b'.repeat(64),evidence_class:'synthetic',outcome:'negative',visibility:'restricted'};
const now='2026-12-29T00:00:00Z';
const base={receipt,verifiedReceiptDigest:receipt.receipt_sha256,registry,catalog,now};
const allow={recipient_kind:'lane',recipient_key:'commercial-studio',decision:'allow',scope:'research.review.internal',receipt_sha256:receipt.receipt_sha256,artifact_sha256:receipt.artifact_sha256,visibility:'restricted',expires_at:'2026-12-30T00:00:00Z'};
const run=(overrides={})=>planResearchHandoff({...base,...overrides});
const granted=(overrides={})=>run({decisions:[allow],...overrides});
test('roster coverage, default deny, no references in held rows',()=>{const r=run();assert.equal(r.rows.length,registry.lanes.length+catalog.products.length);assert.equal(r.held_count,r.rows.length);assert.equal(r.review_candidate_count,0);for(const x of r.rows)for(const k of ['artifact_sha256','receipt_sha256','outcome'])assert.equal(Object.hasOwn(x,k),false);});
test('production gets negative findings for internal review only',()=>{const r=granted();assert.equal(r.review_candidate_count,1);const x=r.rows.find(x=>x.status==='review_candidate');assert.equal(x.purpose,'production_review');assert.equal(x.outcome,'negative');assert.equal(x.ack_required,true);for(const k of ['execution_authorized','publication_authorized','access_grants_created','delivery_verified'])assert.equal(r[k],false);});
for(const [name,patch] of Object.entries({expired:{expires_at:now},wrong_digest:{artifact_sha256:'c'.repeat(64)},wrong_visibility:{visibility:'internal'},wrong_scope:{scope:'publish'},deny:{decision:'deny'}}))test(name,()=>assert.equal(run({decisions:[{...allow,...patch}]}).review_candidate_count,0));
test('unknown recipient and duplicate decisions held',()=>{assert.equal(run({decisions:[{...allow,recipient_key:'unknown-example'}]}).status,'held');assert.equal(run({decisions:[allow,allow]}).status,'held');});
test('wrong custody digest held',()=>assert.equal(run({verifiedReceiptDigest:'c'.repeat(64)}).status,'held'));
test('same receipt stable; correction is distinct',()=>{assert.deepEqual(granted(),granted());const rec={...receipt,receipt_sha256:'d'.repeat(64),outcome:'correction'};const r=run({receipt:rec,verifiedReceiptDigest:rec.receipt_sha256,decisions:[{...allow,receipt_sha256:rec.receipt_sha256}]});assert.notEqual(r.rows.find(x=>x.status==='review_candidate').handoff_key,granted().rows.find(x=>x.status==='review_candidate').handoff_key);});
test('public claim held; observatory cannot publish',()=>{assert.equal(run({receipt:{...receipt,visibility:'public'}}).status,'held');assert.equal(run({decisions:[{...allow,recipient_key:'leiland-observatory'}]}).rows.find(x=>x.key==='leiland-observatory').publication_authorized,false);});
test('new registered lane discovered; duplicate fails closed',()=>{assert.equal(run({registry:{...registry,lanes:[...registry.lanes,{lane_key:'future-specialist',products:[]}]}}).rows.find(x=>x.key==='future-specialist').status,'held_access');assert.equal(run({registry:{...registry,lanes:[...registry.lanes,registry.lanes[0]]}}).status,'held');});

test('existing Passport and Context perform real scoped reads, without delivery or new grants',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'research-handoff-'));
 try{
  const passportStateDir=path.join(root,'passport'),contextStateDir=path.join(root,'context');
  const passport=new EvercraftPassport({stateDir:passportStateDir});
  const grant=(id,actor,scope)=>passport.issueGrant({grant_id:id,idempotency_key:'fixture:'+id,subject_ref:actor,issuer_ref:'evercraft:identity-authority',product:'evercraft-context',scopes:[scope],starts_at:'2026-12-28T00:00:00Z',ends_at:'2026-12-30T00:00:00Z',authority_state:'verified_identity_authority',authority_receipt_ref:'fixture:identity:'+id});
  grant('grant_writer','agent:fixture-writer','context.write.research');
  grant('grant_reader','agent:fixture-studio','context.read.research');
  grant('grant_wrong','agent:fixture-core','context.read.unrelated');
  const fabric=new EvercraftContextFabric({stateDir:contextStateDir,passportStateDir,authorizationClock:()=>now});
  const inserted=fabric.ingestRecord({idempotency_key:'fixture:research:1',record_id:'ctx_fixture',actor_ref:'agent:fixture-writer',namespace:'research',kind:'research_receipt',title:'Synthetic negative result',text:'PRIVATE_FIXTURE_DO_NOT_COPY',evidence_state:'modeled',content_trust_state:'derived_summary',visibility:'restricted',source_ref:'fixture:artifact',source_sha256:'sha256:'+receipt.artifact_sha256,source_receipt_hash:'sha256:'+receipt.receipt_sha256,observed_at:now});
  assert.equal(inserted.state,'recorded');
  const args={...base,contextRecordId:'ctx_fixture',recipientActors:[{kind:'lane',key:'commercial-studio',actor_ref:'agent:fixture-studio'},{kind:'lane',key:'systemia-core',actor_ref:'agent:fixture-core'}],fabric};
  const result=observeResearchContext(args);
  assert.equal(result.context_access_count,1);
  assert.equal(result.rows.length,registry.lanes.length+catalog.products.length);
  assert.equal(result.rows.find(x=>x.key==='commercial-studio'&&x.kind==='lane').status,'context_access_observed');
  assert.equal(result.rows.find(x=>x.key==='systemia-core'&&x.kind==='lane').status,'held_context_unavailable');
  assert.equal(JSON.stringify(result).includes('PRIVATE_FIXTURE_DO_NOT_COPY'),false);
  assert.equal(result.artifact_access_verified,false);
  assert.equal(result.delivery_verified,false);
  assert.equal(result.access_grants_created,false);
  assert.deepEqual(observeResearchContext(args),result);
  assert.equal(observeResearchContext({...args,contextRecordId:'ctx_missing'}).context_access_count,0);
  assert.equal(observeResearchContext({...args,receipt:{...receipt,artifact_sha256:'c'.repeat(64)}}).context_access_count,0);
  passport.revokeGrant({idempotency_key:'fixture:revoke-reader',grant_id:'grant_reader',actor_ref:'agent:fixture-studio',authority_state:'subject_self_revocation',authority_receipt_ref:'fixture:revocation',reason:'fixture revoked',revoked_at:now});
  assert.equal(observeResearchContext(args).context_access_count,0);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('Context errors and conflicting recipient bindings hold without metadata',()=>{
 const args={...base,contextRecordId:'ctx_fixture',recipientActors:[{kind:'lane',key:'commercial-studio',actor_ref:'agent:fixture-studio'}],fabric:{getRecord(){throw Error('unavailable');}}};
 const r=observeResearchContext(args);
 assert.equal(r.context_access_count,0);
 assert.equal(r.rows.every(x=>!x.receipt_sha256&&!x.context_record_id),true);
 assert.equal(observeResearchContext({...args,recipientActors:[...args.recipientActors,...args.recipientActors]}).status,'held');
});

test('native research-to-Intake bounded pass, restart dedupe, authorization and no dispatch',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'research-intake-'));
 try{
  const passportStateDir=path.join(root,'passport'),contextStateDir=path.join(root,'context'),intakeStateDir=path.join(root,'intake');
  const passport=new EvercraftPassport({stateDir:passportStateDir});
  const grant=(id,actor,product,scope)=>passport.issueGrant({grant_id:id,idempotency_key:'fixture:'+id,subject_ref:actor,issuer_ref:'evercraft:identity-authority',product,scopes:[scope],starts_at:'2026-12-28T00:00:00Z',ends_at:'2026-12-30T00:00:00Z',authority_state:'verified_identity_authority',authority_receipt_ref:'fixture:identity:'+id});
  grant('grant_writer','agent:fixture-writer','evercraft-context','context.write.research');
  grant('grant_studio','agent:fixture-studio','evercraft-context','context.read.research');
  grant('grant_core','agent:fixture-core','evercraft-context','context.read.research');
  grant('grant_adapter','adapter:fixture-research','evercraft-intake','intake.write.agent');
  grant('grant_read','agent:fixture-reviewer','evercraft-intake','intake.read');
  const fabric=new EvercraftContextFabric({stateDir:contextStateDir,passportStateDir,authorizationClock:()=>now});
  const intake=new EvercraftIntakeFabric({stateDir:intakeStateDir,passportStateDir});
  const insert=(rec,id)=>fabric.ingestRecord({idempotency_key:'fixture:'+id,record_id:id,actor_ref:'agent:fixture-writer',namespace:'research',kind:'research_receipt',title:'Synthetic evidence',text:'PRIVATE_FIXTURE_NEVER_COPY',evidence_state:'modeled',content_trust_state:'derived_summary',visibility:'restricted',source_ref:'fixture:artifact',source_sha256:'sha256:'+rec.artifact_sha256,source_receipt_hash:'sha256:'+rec.receipt_sha256,observed_at:now});
  insert(receipt,'ctx_fixture');
  const args={...base,contextRecordId:'ctx_fixture',recipientActors:[{kind:'lane',key:'commercial-studio',actor_ref:'agent:fixture-studio'},{kind:'lane',key:'systemia-core',actor_ref:'agent:fixture-core'}],fabric,intake,adapterActorRef:'adapter:fixture-research'};
  const first=stageResearchReviews({...args,maxRecipients:3});
  assert.equal(first.rows.length,3);
  assert.equal(stageResearchReviews({...args,offset:3,maxRecipients:3}).status,'held');
  assert.equal(stageResearchReviews({...args,offset:3,expectedRosterSha256:'0'.repeat(64)}).status,'held');
  let pages=[first],next=first.next_offset;
  while(next!==null){const p=stageResearchReviews({...args,offset:next,maxRecipients:3,expectedRosterSha256:first.roster_sha256});assert.equal(p.status,'review_window_observed');pages.push(p);next=p.next_offset;}
  assert.equal(pages.flatMap(x=>x.rows).length,registry.lanes.length+catalog.products.length);
  assert.equal(pages.reduce((n,p)=>n+p.candidates_recorded,0),2);
  const candidates=pages.flatMap(p=>p.rows).filter(r=>r.status==='candidate_recorded');
  assert.equal(candidates.find(r=>r.key==='commercial-studio').purpose,'production_review');
  assert.equal(candidates.find(r=>r.key==='systemia-core').purpose,'research_review');
  const reopened=new EvercraftIntakeFabric({stateDir:intakeStateDir,passportStateDir});
  const retry=stageResearchReviews({...args,intake:reopened,maxRecipients:100});
  assert.equal(retry.candidates_recorded,0);
  assert.equal(retry.candidates_replayed,2);
  assert.deepEqual(retry.rows.filter(r=>r.status==='candidate_replayed').map(r=>r.candidate_id).sort(),candidates.map(r=>r.candidate_id).sort());
  for(const row of candidates){
   const saved=reopened.getCandidate(row.candidate_id,{actor_ref:'agent:fixture-reviewer',at:now});
   assert.equal(saved.admission_state,'candidate_only');
   assert.equal(saved.latest_admission_decision,null);
   assert.equal(saved.execution_authority_granted,false);
   assert.equal(saved.external_side_effects_authorized,false);
   assert.equal(saved.content_fingerprint,row.fingerprint);
  }
  assert.equal(fs.readFileSync(path.join(intakeStateDir,'candidates.jsonl'),'utf8').includes('PRIVATE_FIXTURE_NEVER_COPY'),false);
  const before=fs.readFileSync(path.join(intakeStateDir,'candidates.jsonl'),'utf8').trim().split('\n').length;
  assert.equal(before,2);
  const corrected={...receipt,receipt_sha256:'d'.repeat(64),outcome:'correction'};
  insert(corrected,'ctx_corrected');
  const revisionArgs={...args,receipt:corrected,verifiedReceiptDigest:corrected.receipt_sha256,contextRecordId:'ctx_corrected',maxRecipients:100};
  const unauth=stageResearchReviews({...revisionArgs,adapterActorRef:'adapter:fixture-unauthorized'});
  assert.equal(unauth.candidates_recorded,0);
  assert.equal(unauth.rows.filter(r=>r.status==='held_intake_or_binding').length,2);
  passport.revokeGrant({idempotency_key:'fixture:revoke-studio',grant_id:'grant_studio',actor_ref:'agent:fixture-studio',authority_state:'subject_self_revocation',authority_receipt_ref:'fixture:revocation',reason:'fixture revoked',revoked_at:now});
  const rev=stageResearchReviews(revisionArgs);
  assert.equal(rev.candidates_recorded,1);
  assert.equal(rev.rows.find(x=>x.kind==='lane'&&x.key==='commercial-studio').status,'held_context_unavailable');
  assert.equal(rev.rows.find(x=>x.kind==='lane'&&x.key==='systemia-core').status,'candidate_recorded');
  assert.equal(rev.admission_verified,false);
  assert.equal(rev.delivery_verified,false);
  assert.equal(rev.execution_authorized,false);
  assert.equal(rev.publication_authorized,false);
  assert.equal(fs.readFileSync(path.join(intakeStateDir,'candidates.jsonl'),'utf8').trim().split('\n').length,3);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('signed production disposition binds persisted candidate, source and actual output bytes',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'research-disposition-'));
 try{
  const passportStateDir=path.join(root,'passport'),contextStateDir=path.join(root,'context'),intakeStateDir=path.join(root,'intake');
  const passport=new EvercraftPassport({stateDir:passportStateDir});
  const grant=(id,actor,product,scope)=>passport.issueGrant({grant_id:id,idempotency_key:'fixture:'+id,subject_ref:actor,issuer_ref:'evercraft:identity-authority',product,scopes:[scope],starts_at:'2026-12-28T00:00:00Z',ends_at:'2026-12-30T00:00:00Z',authority_state:'verified_identity_authority',authority_receipt_ref:'fixture:identity:'+id});
  grant('grant_writer','agent:fixture-writer','evercraft-context','context.write.research');
  grant('grant_studio','agent:fixture-studio','evercraft-context','context.read.research');
  grant('grant_intake_reader','agent:fixture-studio','evercraft-intake','intake.read');
  grant('grant_adapter','adapter:fixture-research','evercraft-intake','intake.write.agent');
  const fabric=new EvercraftContextFabric({stateDir:contextStateDir,passportStateDir,authorizationClock:()=>now});
  const intake=new EvercraftIntakeFabric({stateDir:intakeStateDir,passportStateDir});
  const sha=b=>createHash('sha256').update(b).digest('hex');
  const sourceBytes=Buffer.from(JSON.stringify({evidence_class:'synthetic',outcome:'negative',claim:'Fixture rejected the example hypothesis.'}));
  const rec={...receipt,artifact_sha256:sha(sourceBytes)};
  const outcomeBytes=Buffer.from(JSON.stringify({kind:'fixture_production_brief',source_sha256:rec.artifact_sha256,story:'Why a negative result matters',evidence_class:'synthetic',release_authorized:false}));
  fabric.ingestRecord({idempotency_key:'fixture:research',record_id:'ctx_fixture',actor_ref:'agent:fixture-writer',namespace:'research',kind:'research_receipt',title:'Fixture',text:'PRIVATE_FIXTURE_NEVER_COPY',evidence_state:'modeled',content_trust_state:'derived_summary',visibility:'restricted',source_ref:'fixture:artifact',source_sha256:'sha256:'+rec.artifact_sha256,source_receipt_hash:'sha256:'+rec.receipt_sha256,observed_at:now});
  const args={...base,receipt:rec,contextRecordId:'ctx_fixture',recipientActors:[{kind:'lane',key:'commercial-studio',actor_ref:'agent:fixture-studio'}],fabric,intake,adapterActorRef:'adapter:fixture-research'};
  const staged=stageResearchReviews({...args,maxRecipients:100});
  assert.equal(staged.candidates_recorded,1);
  const row=staged.rows.find(r=>r.status==='candidate_recorded');
  const c=intake.getCandidate(row.candidate_id,{actor_ref:'agent:fixture-studio',at:now});
  const keys=generateKeyPairSync('ed25519'),other=generateKeyPairSync('ed25519');
  const recipientTrust={status:'active',role:'research-review-recipient',recipient_kind:'lane',recipient_key:'commercial-studio',actor_ref:'agent:fixture-studio',actor_type:'agent',actor_id:'fixture-studio',key_id:'fixture-key',public_key_pem:keys.publicKey.export({type:'spki',format:'pem'})};
  const claims={scope:'research.review.disposition',handoff_key:'research:'+rec.receipt_sha256+':lane:commercial-studio',candidate_id:row.candidate_id,fingerprint:row.fingerprint,artifact_sha256:rec.artifact_sha256,recipient_kind:'lane',recipient_key:'commercial-studio',disposition:'production_review_reported',outcome_sha256:sha(outcomeBytes)};
  const signed=(patch={},issuedAt=now,key=keys.privateKey)=>signAttestation(createAttestationPayload({subjectType:'research-review-disposition',subjectId:c.external_event_id,actor:{type:'agent',id:'fixture-studio'},keyId:'fixture-key',claims:{...claims,...patch},issuedAt}),key);
  const observation={...args,recipient:{kind:'lane',key:'commercial-studio'},candidateId:row.candidate_id,recipientTrust,attestation:signed(),sourceBytes,outcomeBytes};
  const reopened=new EvercraftIntakeFabric({stateDir:intakeStateDir,passportStateDir});
  const result=observeResearchDisposition({...observation,intake:reopened});
  assert.equal(result.status,'production_review_reported');
  assert.equal(result.signature_verified,true);
  assert.equal(result.source_bytes_verified,true);
  assert.equal(result.outcome_bytes_verified,true);
  for(const k of ['artifact_delivery_verified','admission_verified','live_adoption_verified','execution_authorized','publication_authorized'])assert.equal(result[k],false);
  assert.equal(JSON.stringify(result).includes('Why a negative result matters'),false);
  assert.deepEqual(observeResearchDisposition(observation),result);
  const reject=overrides=>assert.equal(observeResearchDisposition({...observation,...overrides}).status,'held');
  reject({attestation:signed({},now,other.privateKey)});
  reject({attestation:signed({fingerprint:'sha256:'+'9'.repeat(64)})});
  reject({attestation:signed({publication_authorized:true})});
  reject({attestation:signed({},'2026-12-30T00:00:00Z')});
  reject({attestation:signed({},'2026-12-28T00:00:00Z')});
  reject({attestation:signed({candidate_id:'candidate_'+'a'.repeat(36)})});
  reject({sourceBytes:Buffer.from('different source')});
  reject({outcomeBytes:Buffer.from('different outcome')});
  reject({recipientTrust:{...recipientTrust,status:'revoked'}});
  reject({recipientTrust:{...recipientTrust,recipient_key:'systemia-core'}});
  reject({recipient:{kind:'lane',key:'systemia-core'}});
  for(const disposition of ['reuse_reported','not_applicable_reported','blocked_reported']){
   const d=observeResearchDisposition({...observation,attestation:signed({disposition})});
   assert.equal(d.status,disposition);assert.equal(d.live_adoption_verified,false);
  }
  passport.revokeGrant({idempotency_key:'fixture:revoke-intake',grant_id:'grant_intake_reader',actor_ref:'agent:fixture-studio',authority_state:'subject_self_revocation',authority_receipt_ref:'fixture:revocation',reason:'fixture revoked',revoked_at:now});
  reject({});
  assert.equal(fs.readFileSync(path.join(intakeStateDir,'candidates.jsonl'),'utf8').trim().split('\n').length,1);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
