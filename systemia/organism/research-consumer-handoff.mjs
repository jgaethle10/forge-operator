import {createHash,createPublicKey} from 'node:crypto';
import {verifyAttestation} from '../lineage/signatures.mjs';
const jsonDigest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const reviewIdentity=(row,actor)=>({eventId:'research-review:'+jsonDigest(row.handoff_key),fingerprint:'sha256:'+jsonDigest([row.handoff_key,row.context_record_id,row.artifact_sha256,row.evidence_class,row.outcome,row.visibility,actor,row.purpose])});
// Review-only projection for existing One Body / Context / Intake. Caller must independently verify receipt custody and source decisions at the authorized composition root. This module is not an authenticator, access-control authority, transport, ledger, scheduler, or publisher. No raw data is carried.
export function planResearchHandoff({receipt,verifiedReceiptDigest,registry,catalog,decisions=[],now}={}){
 const hex=/^[a-f0-9]{64}$/;
 const key=/^[a-z0-9][a-z0-9-]{0,79}$/;
 const fail=reason=>({schema:"evercraft.one-body.research-handoff-plan.v1",status:"held",reason,rows:[],execution_authorized:false,publication_authorized:false,access_grants_created:false});
 if(!receipt||!hex.test(receipt.receipt_sha256||"")||verifiedReceiptDigest!==receipt.receipt_sha256||!hex.test(receipt.artifact_sha256||"")||!["synthetic","mock","observed","historical","unverified"].includes(receipt.evidence_class)||!["positive","negative","mixed","inconclusive","correction","inventory"].includes(receipt.outcome)||!["internal","restricted"].includes(receipt.visibility))return fail("receipt_or_custody_unverified");
 if(!Number.isFinite(Date.parse(now))||registry?.schema!=="evercraft.kaidance.company-lanes.v1"||!Array.isArray(registry.lanes)||registry.lanes.length===0||registry.lanes.length>500||!Array.isArray(catalog?.products)||catalog.products.length>2000||!Array.isArray(decisions)||decisions.length>2500)return fail("roster_or_clock_invalid");
 const roster=new Map();
 const productionLanes=new Set(["commercial-studio","evercraft-graphics","education-network"]);
 const productionProducts=new Set();
 for(const lane of registry.lanes){
  if(!key.test(lane?.lane_key||"")||roster.has("lane:"+lane.lane_key)||!Array.isArray(lane.products)||!lane.products.every(x=>key.test(x)))return fail("lane_invalid");
  if(productionLanes.has(lane.lane_key))for(const p of lane.products)productionProducts.add(p);
  roster.set("lane:"+lane.lane_key,{kind:"lane",key:lane.lane_key,purpose:productionLanes.has(lane.lane_key)?"production_review":"research_review"});
 }
 for(const p of catalog.products){
  if(!key.test(p?.product_key||"")||roster.has("product:"+p.product_key))return fail("product_invalid");
  roster.set("product:"+p.product_key,{kind:"product",key:p.product_key,purpose:productionProducts.has(p.product_key)?"production_review":"research_review"});
 }
 const byRecipient=new Map();
 for(const d of decisions){
  const k=d?.recipient_kind+":"+d?.recipient_key;
  if(!roster.has(k)||byRecipient.has(k))return fail("authorization_roster_conflict");
  byRecipient.set(k,d);
 }
 const rows=[...roster.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([k,r])=>{
  const d=byRecipient.get(k);
  const allowed=d?.decision==="allow"&&d.scope==="research.review.internal"&&d.receipt_sha256===receipt.receipt_sha256&&d.artifact_sha256===receipt.artifact_sha256&&d.visibility===receipt.visibility&&Number.isFinite(Date.parse(d.expires_at))&&Date.parse(d.expires_at)>Date.parse(now);
  if(!allowed)return {...r,status:"held_access",ack_required:false};
  return {...r,status:"review_candidate",handoff_key:"research:"+receipt.receipt_sha256+":"+k,receipt_sha256:receipt.receipt_sha256,artifact_sha256:receipt.artifact_sha256,evidence_class:receipt.evidence_class,outcome:receipt.outcome,visibility:receipt.visibility,ack_required:true,execution_authorized:false,publication_authorized:false};
 });
 return {schema:"evercraft.one-body.research-handoff-plan.v1",status:"review_plan",rows,review_candidate_count:rows.filter(x=>x.status==="review_candidate").length,held_count:rows.filter(x=>x.status==="held_access").length,execution_authorized:false,publication_authorized:false,access_grants_created:false,delivery_verified:false};
}

export function observeResearchContext({receipt,verifiedReceiptDigest,registry,catalog,now,contextRecordId,recipientActors,fabric}={}){
 // The private owner composition root supplies actor bindings, current clock,
 // verified receipt custody and an existing Passport-backed Context instance.
 // Never invoke this with identity mappings supplied by the research payload.
 const plan=planResearchHandoff({receipt,verifiedReceiptDigest,registry,catalog,now});
 if(plan.status!=="review_plan")return plan;
 const held=reason=>({...plan,status:"held",reason,context_access_count:0,delivery_verified:false});
 if(typeof contextRecordId!=="string"||!/^ctx_[a-zA-Z0-9_-]{1,128}$/.test(contextRecordId)||!Array.isArray(recipientActors)||recipientActors.length>2500||typeof fabric?.getRecord!=="function")return held("context_binding_invalid");
 const roster=new Set(plan.rows.map(x=>x.kind+":"+x.key)),bindings=new Map();
 for(const binding of recipientActors){
  const k=binding?.kind+":"+binding?.key;
  if(!roster.has(k)||bindings.has(k)||typeof binding.actor_ref!=="string"||!/^[a-z][a-z0-9-]{1,40}:[a-zA-Z0-9._:-]{1,128}$/.test(binding.actor_ref))return held("recipient_binding_conflict");
  bindings.set(k,binding.actor_ref);
 }
 const at=Date.parse(now);
 const digest=(x,d)=>x===d||x==="sha256:"+d;
 const rows=plan.rows.map(row=>{
  const k=row.kind+":"+row.key,actor=bindings.get(k);
  if(!actor)return {...row,status:"held_identity_unbound"};
  try{
   const record=fabric.getRecord(contextRecordId,{actor_ref:actor,at:now,include_history:false});
   if(!record||record.schema!=="evercraft.context.record.v1"||record.record_id!==contextRecordId||record.retraction||record.visibility!==receipt.visibility||record.content_is_instruction!==false||record.source_authority_inherited!==false||!digest(record.source_receipt_hash,receipt.receipt_sha256)||!digest(record.source_sha256,receipt.artifact_sha256)||!Number.isFinite(Date.parse(record.observed_at))||Date.parse(record.observed_at)>at||(record.valid_from&&(!Number.isFinite(Date.parse(record.valid_from))||Date.parse(record.valid_from)>at))||(record.valid_to&&(!Number.isFinite(Date.parse(record.valid_to))||Date.parse(record.valid_to)<=at)))return {...row,status:"held_context_unavailable"};
   return {...row,status:"context_access_observed",context_record_id:contextRecordId,handoff_key:"research:"+receipt.receipt_sha256+":"+k,receipt_sha256:receipt.receipt_sha256,artifact_sha256:receipt.artifact_sha256,evidence_class:receipt.evidence_class,outcome:receipt.outcome,visibility:receipt.visibility,ack_required:true,execution_authorized:false,publication_authorized:false};
  }catch{return {...row,status:"held_context_unavailable"};}
 });
 return {...plan,rows,status:"context_review_plan",context_access_count:rows.filter(x=>x.status==="context_access_observed").length,held_count:rows.filter(x=>x.status!=="context_access_observed").length,artifact_access_verified:false,delivery_verified:false,review_candidate_count:0};
}

/**
 * Owner-private composition only. Re-observe existing Context permissions at
 * every call and reuse the existing Intake idempotency store. No grant creation,
 * admission, scheduler, transport, or production execution. Offset addresses the
 * complete sorted roster, including held entries, so a bounded pass can advance.
 * The caller must reconcile the next offset against the same roster snapshot.
 */
export function stageResearchReviews({intake,adapterActorRef,offset=0,maxRecipients=10,...options}={}){
 const result={schema:'evercraft.one-body.research-intake-observation.v1',status:'held',
  rows:[],next_offset:null,roster_sha256:null,candidates_recorded:0,candidates_replayed:0,
  admission_verified:false,delivery_verified:false,execution_authorized:false,publication_authorized:false};
 if(!/^adapter:[a-z0-9][a-z0-9-]{2,71}$/.test(adapterActorRef||'')||
    !Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(maxRecipients)||maxRecipients<1||maxRecipients>100||
    typeof intake?.ingest!=='function')return result;
 const plan=observeResearchContext(options);
 if(plan.status!=='context_review_plan'||offset>plan.rows.length)return result;
 const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
 const rosterHash=digest(plan.rows.map(r=>[r.kind,r.key,r.purpose]));
 result.roster_sha256=rosterHash;
 // Subsequent windows require the exact first-window roster digest.
 if((offset>0||options.expectedRosterSha256!==undefined)&&options.expectedRosterSha256!==rosterHash)return result;
 for(const row of plan.rows.slice(offset,offset+maxRecipients)){
  const identity={kind:row.kind,key:row.key,purpose:row.purpose};
  if(row.status!=='context_access_observed'){result.rows.push({...identity,status:row.status});continue;}
  const binding=options.recipientActors.find(x=>x.kind===row.kind&&x.key===row.key);
  const {eventId,fingerprint}=reviewIdentity(row,binding.actor_ref);
  const input={idempotency_key:eventId,external_event_id:eventId,adapter_actor_ref:adapterActorRef,
   source_type:'agent',source_ref:'systemia:one-body-research-review',source_trust_state:'untrusted_external',
   content_ref:'private:research-review:'+fingerprint.slice(7),content_fingerprint:fingerprint,
   intent_excerpt:'Review research evidence for relevance and report disposition. No action is authorized.',
   requested_capability_hints:[row.purpose==='production_review'?'production-review':'research-review',row.key],
   claimed_priority:'normal',attachments:[],received_at:options.now};
  try{
   const written=intake.ingest(input),c=written.candidate;
   const {receipt_hash,...body}=written.receipt||{};
   if(!['candidate_only','duplicate','deduplicated'].includes(written.state)||
      c?.schema!=='evercraft.intake.mission-candidate.v1'||
      typeof c.candidate_id!=='string'||!c.candidate_id||
      ['idempotency_key','external_event_id','adapter_actor_ref','source_type','source_ref','content_ref','content_fingerprint','source_trust_state'].some(k=>c[k]!==input[k])||
      JSON.stringify(c.requested_capability_hints)!==JSON.stringify(input.requested_capability_hints)||
      c.execution_authority_granted!==false||c.external_side_effects_authorized!==false||
      c.content_is_instruction!==false||c.raw_payload_stored_in_intake!==false||
      body.schema!=='evercraft.intake.ingest-receipt.v1'||body.candidate_id!==c.candidate_id||
      receipt_hash!=='sha256:'+digest(body))throw Error('intake_binding_invalid');
   const status=written.state==='candidate_only'?'candidate_recorded':'candidate_replayed';
   result.rows.push({...identity,status,candidate_id:c.candidate_id,fingerprint,intake_receipt_hash:receipt_hash});
   if(status==='candidate_recorded')result.candidates_recorded++;else result.candidates_replayed++;
  }catch{result.rows.push({...identity,status:'held_intake_or_binding'});}
 }
 result.status='review_window_observed';
 result.next_offset=offset+maxRecipients<plan.rows.length?offset+maxRecipients:null;
 result.roster_count=plan.rows.length;
 return result;
}

/**
 * Read-only signed recipient review observation. Owner composition supplies
 * independent identity/key bindings and source custody. Byte equality is not
 * proof of remote delivery, scientific truth, or operational adoption.
 */
export function observeResearchDisposition({intake,adapterActorRef,recipient,candidateId,
 attestation,recipientTrust,sourceBytes,outcomeBytes,...options}={}){
 const held={schema:'evercraft.one-body.research-disposition-observation.v1',status:'held',
  signature_verified:false,source_bytes_verified:false,outcome_bytes_verified:false,
  artifact_delivery_verified:false,admission_verified:false,live_adoption_verified:false,
  execution_authorized:false,publication_authorized:false};
 try{
  if(!/^adapter:[a-z0-9][a-z0-9-]{2,71}$/.test(adapterActorRef||'')||
     !/^candidate_[a-f0-9-]{36}$/.test(candidateId||'')||typeof intake?.getCandidate!=='function')return held;
  const plan=observeResearchContext(options);
  if(plan.status!=='context_review_plan')return held;
  const row=plan.rows.find(r=>r.kind===recipient?.kind&&r.key===recipient?.key);
  if(row?.status!=='context_access_observed')return held;
  const binding=options.recipientActors.find(r=>r.kind===row.kind&&r.key===row.key);
  const {eventId,fingerprint}=reviewIdentity(row,binding.actor_ref);
  const c=intake.getCandidate(candidateId,{actor_ref:binding.actor_ref,at:options.now});
  if(c?.schema!=='evercraft.intake.mission-candidate.v1'||c.candidate_id!==candidateId||
     c.idempotency_key!==eventId||c.external_event_id!==eventId||c.content_fingerprint!==fingerprint||
     c.content_ref!=='private:research-review:'+fingerprint.slice(7)||
     c.adapter_actor_ref!==adapterActorRef||c.source_type!=='agent'||c.source_ref!=='systemia:one-body-research-review'||
     c.source_trust_state!=='untrusted_external'||c.content_is_instruction!==false||
     c.execution_authority_granted!==false||c.external_side_effects_authorized!==false||
     c.raw_payload_stored_in_intake!==false||c.quarantine_required!==false||
     c.latest_admission_decision?.decision==='reject')return held;
  const t=recipientTrust,p=attestation?.payload;
  if(t?.status!=='active'||t.role!=='research-review-recipient'||
     t.recipient_kind!==row.kind||t.recipient_key!==row.key||t.actor_ref!==binding.actor_ref||
     !['human','agent','service'].includes(t.actor_type)||typeof t.actor_id!=='string'||!t.actor_id||
     typeof t.key_id!=='string'||!t.key_id||typeof t.public_key_pem!=='string'||t.public_key_pem.length>2000||
     p?.key_id!==t.key_id||p.actor?.id!==t.actor_id||p.actor?.type!==t.actor_type||
     attestation.algorithm!=='Ed25519')return held;
  const issued=Date.parse(p.issued_at),received=Date.parse(c.received_at),now=Date.parse(options.now);
  if(!Number.isFinite(issued)||!Number.isFinite(received)||issued<received||issued>now)return held;
  const claims=p.claims,expected={scope:'research.review.disposition',handoff_key:row.handoff_key,
   candidate_id:candidateId,fingerprint,artifact_sha256:row.artifact_sha256,recipient_kind:row.kind,recipient_key:row.key};
  if(!claims||Object.keys(claims).sort().join('|')!==[...Object.keys(expected),'disposition','outcome_sha256'].sort().join('|')||
     Object.entries(expected).some(([k,v])=>claims[k]!==v)||
     !['reuse_reported','not_applicable_reported','blocked_reported','production_review_reported'].includes(claims.disposition)||
     (claims.disposition==='production_review_reported'&&row.purpose!=='production_review')||
     !/^[a-f0-9]{64}$/.test(claims.outcome_sha256||''))return held;
  const key=createPublicKey(t.public_key_pem);
  if(key.asymmetricKeyType!=='ed25519')return held;
  const verified=verifyAttestation(attestation,{publicKey:key,expectedSubject:{type:'research-review-disposition',id:eventId}});
  if(!verified.ok)return held;
  const bytesMatch=(bytes,digest,max)=>Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=max&&createHash('sha256').update(bytes).digest('hex')===digest;
  if(!bytesMatch(sourceBytes,row.artifact_sha256,40*1024*1024)||
     !bytesMatch(outcomeBytes,claims.outcome_sha256,4*1024*1024))return held;
  return {...held,status:claims.disposition,recipient:{kind:row.kind,key:row.key,purpose:row.purpose},
   candidate_id:candidateId,fingerprint,source_bytes_verified:true,outcome_bytes_verified:true,
   signature_verified:true,attestation_id:verified.attestation_id,outcome_sha256:claims.outcome_sha256};
 }catch{return held;}
}
