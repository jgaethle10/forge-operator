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
