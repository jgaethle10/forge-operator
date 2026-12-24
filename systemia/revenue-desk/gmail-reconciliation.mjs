import {createHmac,createHash} from 'node:crypto';

// Read-only reconciliation of an authorized PRIVATE Gmail export with existing
// Systemia lead records. Does not fetch mail, create permits, send, or mutate a CRM.
const VALID_MAIL_DIRECTIONS=new Set(['inbound','outbound']);
const VALID_STAGES=new Set(['researched','verified','contact_ready','sent','replied','quoted','accepted','invoiced','paid','fulfilled']);
const BLOCK_STATES=new Set(['opted_out','bounced','delivery_delayed','blocked','do_not_contact','customer_hold','declined']);
const clean=v=>String(v??'').trim();
function parseTime(value,field){
 const t=Date.parse(clean(value));
 if(!Number.isFinite(t))throw Error(field+'_invalid');
 return t;
}
function canonicalEmail(email){
 const value=clean(email).toLowerCase().replace(/^mailto:/,'');
 if(value.length>254||/\s/.test(value)||! /^[^\s@]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(value))return null;
 return value;
}
function digest(key,value){
 if(typeof key!=='string'||Buffer.byteLength(key)<32)throw Error('private_hmac_key_required');
 return 'hmac256:'+createHmac('sha256',key).update(value).digest('hex');
}

// Private authoritative organization registry. No guessing from email domains
// (shared providers and franchises make that unsafe). A held organization stays
// held until the trusted registry is explicitly revised after review.
function organizationIndex(registry){
 const map=new Map(),keys=new Set();
 if(!Array.isArray(registry)||registry.length===0)return {map,valid:false};
 for(const org of registry){
  const key=clean(org?.organization_key),state=clean(org?.state);
  if(!key||keys.has(key)||!['clear','customer_hold','do_not_contact','review_required'].includes(state)||
     !clean(org?.evidence_ref)||!Array.isArray(org?.contact_emails)||!org.contact_emails.length)
   return {map:new Map(),valid:false};
  keys.add(key);
  // Optional explicit email-to-Passport bindings; legacy rows remain
  // observation-only at the reservation gate. Never infer array alignment.
  const bindings=new Map();
  if(org.contact_bindings!==undefined){
   if(!Array.isArray(org.contact_bindings)||!Array.isArray(org.contact_subject_refs))
    return {map:new Map(),valid:false};
   for(const entry of org.contact_bindings){
    const email=canonicalEmail(entry?.email),subject=clean(entry?.subject_ref);
    if(!email||bindings.has(email)||!org.contact_emails.some(x=>canonicalEmail(x)===email)||
       !/^contact:[A-Za-z0-9_.:-]{1,120}$/.test(subject)||!org.contact_subject_refs.includes(subject))
     return {map:new Map(),valid:false};
    bindings.set(email,subject);
   }
  }
  for(const addr of org.contact_emails){
   const email=canonicalEmail(addr);
   if(!email)return {map:new Map(),valid:false};
   if(map.has(email)&&map.get(email).key!==key)return {map:new Map(),valid:false};
   map.set(email,{key,state,subject:bindings.get(email)||null});
  }
 }
 return {map,valid:true};
}

function fingerprint(v){return 'sha256:'+createHash('sha256').update(v).digest('hex');}
// A trusted coverage reviewer must independently verify these evidence refs.
// Projection preserves opaque references, not customer data. No send authority.
const RECOGNITION_VERSION='2026-12-13';
const SHA256=/^sha256:[0-9a-f]{64}$/;
const HMAC256=/^hmac256:[0-9a-f]{64}$/;
const REVIEW_REFS=['business_evidence_ref','scope_review_ref','inline_delivery_ref','mobile_review_ref','comprehension_review_ref'];
function projectRecognitionReview(review,key){
 if(!review||review.standard_version!==RECOGNITION_VERSION||
    !['solution','specialist_assessment'].includes(review.offer_kind)||
    !['message_sha256','mime_sha256','visual_sha256'].every(k=>typeof review[k]==='string'&&SHA256.test(review[k]))||
    !REVIEW_REFS.every(k=>typeof review[k]==='string'&&review[k].trim())||
    (review.offer_kind==='specialist_assessment'&&
      (typeof review.assessment_justification_ref!=='string'||!review.assessment_justification_ref.trim())))return null;
 return {standard_version:RECOGNITION_VERSION,offer_kind:review.offer_kind,
  message_sha256:review.message_sha256,mime_sha256:review.mime_sha256,visual_sha256:review.visual_sha256,
  ...Object.fromEntries(REVIEW_REFS.map(k=>[k,digest(key,review[k])])),
  assessment_justification_ref:review.offer_kind==='specialist_assessment'?digest(key,review.assessment_justification_ref):null};
}
function recognitionReasons(review,message,opportunity){
 if(!review||review.standard_version!==RECOGNITION_VERSION||
    !['solution','specialist_assessment'].includes(review.offer_kind)||
    !REVIEW_REFS.every(k=>typeof review[k]==='string'&&HMAC256.test(review[k]))||
    (review.offer_kind==='specialist_assessment'&&!HMAC256.test(review.assessment_justification_ref??'')))
   return ['recognition_review_missing_or_invalid'];
 const reasons=[];
 if(typeof message!=='string'||review.message_sha256!==fingerprint(message))reasons.push('recognition_review_message_mismatch');
 for(const k of ['mime_sha256','visual_sha256']){
  if(typeof review[k]!=='string'||!SHA256.test(review[k])||opportunity[k]!==review[k])
   reasons.push('recognition_review_'+k+'_mismatch');
 }
 if(opportunity.offer_kind!==review.offer_kind)reasons.push('recognition_review_offer_kind_mismatch');
 return reasons;
}
function assertArray(v,n){if(!Array.isArray(v))throw Error(n+'_array_required');}
function safeCount(x){return Number.isSafeInteger(x)&&x>=0?x:null;}

/** Canonical private Gmail export rows: {message_id,thread_id,direction,
 * occurred_at,from_address,to_addresses[],is_auto_reply?,is_bounce?}.
 * For Gmail Sent, each record is counted even if it is a reply. Bulk recipients
 * use per-recipient conservative units; never infer deliverability from SENT.
 */
export function reconcileGmailOutreach({
 messages=[],prospects=[],deliveryEvents=[],now=new Date().toISOString(),hmacKey,
 historyComplete=false,providerDailyCap=null,coldTarget=400,replyReserve=100,
 minimumCooldownHours=72,organizationRegistry=null
}={}){
 assertArray(messages,'messages');assertArray(prospects,'prospects');assertArray(deliveryEvents,'delivery_events');
 if(deliveryEvents.length>100000)throw Error('delivery_event_batch_too_large');
 const organizations=organizationIndex(organizationRegistry);
 const clock=parseTime(now,'now'),cold=safeCount(coldTarget),reserve=safeCount(replyReserve);
 const cap=safeCount(providerDailyCap);
 if(cold===null||reserve===null||!Number.isSafeInteger(minimumCooldownHours)||minimumCooldownHours<0)
   throw Error('invalid_quota_configuration');
 // Refuse a real quota claim when the Gmail export is incomplete or has
 // unknown recipient counts. Local projections remain shadow-only.
 const seenIds=new Set(),mail=[],invalid=[];
 for(const m of messages){
  const id=clean(m?.message_id),direction=clean(m?.direction);
  if(!id||!VALID_MAIL_DIRECTIONS.has(direction)||!m?.occurred_at){
   invalid.push('missing_email_receipt_fields');continue;
  }
  let t;try{t=parseTime(m.occurred_at,'message_occurred_at');}
  catch{invalid.push('invalid_email_timestamp');continue;}
  if(t>clock+300000){invalid.push('future_email_receipt');continue;}
  if(seenIds.has(id))continue;
  seenIds.add(id);
  const addresses=Array.isArray(m.to_addresses)?m.to_addresses:[];
  const recipients=[...new Set(addresses.map(canonicalEmail).filter(Boolean))];
  if(direction==='outbound'&&recipients.length!==addresses.length){
    invalid.push('unverified_outbound_recipient');continue;
  }
  if(direction==='outbound'&&!recipients.length){
    invalid.push('outbound_recipient_missing');continue;
  }
  const sender=canonicalEmail(m.from_address);
  if(direction==='inbound'&&!sender){
    invalid.push('inbound_sender_missing');continue;
  }
  mail.push({id,thread_id:clean(m.thread_id)||null,direction,time:t,
    recipients,recipient_keys:recipients.map(x=>digest(hmacKey,x)),
    sender_key:sender?digest(hmacKey,sender):null,
    content_ref:clean(m.content_fingerprint)||null,
    is_auto_reply:m.is_auto_reply===true,is_bounce:m.is_bounce===true,
    failed_keys:direction==='inbound'&&m.is_bounce===true&&Array.isArray(m.failed_recipient_addresses)?
      [...new Set(m.failed_recipient_addresses.map(canonicalEmail).filter(Boolean).map(x=>digest(hmacKey,x)))]:[]});
 }
 const trailing=mail.filter(m=>m.direction==='outbound'&&m.time>clock-86400000&&m.time<=clock);
 const sentUnits=trailing.reduce((n,m)=>n+Math.max(1,m.recipients.length),0);
 const actualCap=cap===null?null:cap;
 const usedColdBudget=Math.max(0,Math.min(cold,actualCap===null?cold:actualCap-reserve));
 const coldRemaining=actualCap===null?0:Math.max(0,Math.min(usedColdBudget,actualCap-reserve-sentUnits));
 const providerRemaining=actualCap===null?0:Math.max(0,actualCap-sentUnits);
 // Reconciled from #2405: operator-attested DSNs can only add holds.
 const deliveryByContact=new Map(),seenDeliveryEvents=new Map();
 const byOutboundMessage=new Map(mail.filter(m=>m.direction==='outbound').map(m=>[m.id,m]));
 let acceptedDeliveryEvents=0,rejectedDeliveryEvents=0;
 for(const ev of deliveryEvents){
  const dsnId=clean(ev?.dsn_message_id),originalId=clean(ev?.original_sent_message_id);
  const recipient=canonicalEmail(ev?.recipient_address),kind=clean(ev?.delivery_state);
  const sent=byOutboundMessage.get(originalId);
  let eventTime=null;
  try{eventTime=parseTime(ev?.occurred_at,'delivery_event_occurred_at');}catch{}
  if(!/^[A-Za-z0-9_-]{1,256}$/.test(dsnId)||!originalId||dsnId===originalId||!recipient||
     !['permanent_failure','temporary_delay'].includes(kind)||
     ev?.source_kind!=='gmail_delivery_status_notification'||ev?.source_verified_by_operator!==true||
     eventTime===null||eventTime>clock+300000||!sent||eventTime<sent.time||
     !sent.recipients.includes(recipient)){
    rejectedDeliveryEvents++;invalid.push('untrusted_or_unmatched_delivery_status');continue;
  }
  const key=digest(hmacKey,recipient);
  // One DSN may cover several recipients; dedupe by DSN and exact recipient.
  const eventKey=JSON.stringify([dsnId,key]),signature=JSON.stringify([originalId,kind,eventTime]);
  const previous=seenDeliveryEvents.get(eventKey);
  if(previous===signature)continue;
  if(previous!==undefined){rejectedDeliveryEvents++;invalid.push('conflicting_delivery_status');}
  else{seenDeliveryEvents.set(eventKey,signature);acceptedDeliveryEvents++;}
  // Even a conflicting valid event may impose a more conservative hold; never clear it.
  const prev=deliveryByContact.get(key);
  if(!prev||(kind==='permanent_failure'&&prev.kind!=='permanent_failure')||
      (kind===prev.kind&&eventTime>prev.time))
    deliveryByContact.set(key,{kind,time:eventTime,dsn_ref:digest(hmacKey,'gmail-dsn:'+dsnId)});
 }
 const provenComplete=historyComplete===true&&invalid.length===0&&actualCap!==null&&actualCap>=reserve;

 const addressed=new Map();
 for(const m of mail){
  if(m.direction!=='outbound')continue;
  for(const key of m.recipient_keys){
   const prev=addressed.get(key);
   if(!prev||prev.time<m.time)addressed.set(key,m);
  }
 }
 // Only explicit registry bindings establish organization identity.
 const contactedOrganizations=new Set();
 for(const m of mail){
  if(m.direction!=='outbound')continue;
  for(const email of m.recipients){
   const org=organizations.map.get(email);
   if(org)contactedOrganizations.add(org.key);
  }
 }
 const byThread=new Map();
 for(const m of mail){
  if(!m.thread_id)continue;
  const a=byThread.get(m.thread_id)||[];
  a.push(m);byThread.set(m.thread_id,a);
 }
 // A DSN is a review hold, not proof of permanent failure or buyer intent.
 // Detached notices may carry explicit failed-recipient metadata. Without it,
 // only a single earlier recipient in the same thread is a possible match.
 // Never guess a recipient for a detached or ambiguous notice.
 const bounceReviewKeys=new Set();
 let unresolvedBounces=0,recentUnresolvedBounces=0;
 for(const notice of mail.filter(m=>m.direction==='inbound'&&m.is_bounce)){
  const matched=notice.failed_keys.length?notice.failed_keys.filter(k=>{
   const sent=addressed.get(k);
   return !!sent&&mail.some(m=>m.direction==='outbound'&&m.time<=notice.time&&m.recipient_keys.includes(k));
  }):[];
  let possible=matched;
  if(!notice.failed_keys.length&&notice.thread_id){
   const earlier=(byThread.get(notice.thread_id)||[]).filter(m=>m.direction==='outbound'&&m.time<=notice.time);
   const keys=[...new Set(earlier.flatMap(m=>m.recipient_keys))];
   if(keys.length===1)possible=keys;
  }
  for(const k of possible)bounceReviewKeys.add(k);
  if(!possible.length||(notice.failed_keys.length&&matched.length!==notice.failed_keys.length)){
   unresolvedBounces++;
   if(notice.time>clock-86400000&&notice.time<=clock)recentUnresolvedBounces++;
  }
 }
 const groupedOpportunityLastSend=new Map();
 for(const p of prospects){
  const prospectId=clean(p?.prospect_key);
  const email=canonicalEmail(p?.business_email);
  if(!prospectId||!email)continue;
  const sent=addressed.get(digest(hmacKey,email));
  if(sent&&(!groupedOpportunityLastSend.get(prospectId)||groupedOpportunityLastSend.get(prospectId).time<sent.time))
    groupedOpportunityLastSend.set(prospectId,sent);
 }
 const keyedProspects=[],usedKeys=new Set(),usedContacts=new Set(),usedOpportunities=new Set(),usedOrganizations=new Set();
 for(const p of prospects){
  const prospectKey=clean(p?.prospect_key);
  const email=canonicalEmail(p?.business_email);
  if(!prospectKey||!email){
    invalid.push('prospect_missing_verified_business_contact');continue;
  }
  const emailKey=digest(hmacKey,email);
  const composite=prospectKey+'|'+emailKey;
  if(usedKeys.has(composite))continue;
  usedKeys.add(composite);
  const latest=addressed.get(emailKey)||groupedOpportunityLastSend.get(prospectKey)||null;
  const event=deliveryByContact.get(emailKey);
  const status=BLOCK_STATES.has(p.contact_state)?p.contact_state:
    event?.kind==='permanent_failure'?'bounced':
    event?.kind==='temporary_delay'?'delivery_delayed':clean(p.contact_state)||'unknown';
  const stage=VALID_STAGES.has(p.stage)?p.stage:'researched';
  const inbound=mail.filter(m=>m.direction==='inbound'&&m.sender_key===emailKey&&!m.is_auto_reply&&!m.is_bounce);
  const latestBuyerReply=inbound.sort((a,b)=>b.time-a.time)[0]||null;
  const cooldown=Boolean(latest&&clock-latest.time<3600000*minimumCooldownHours);
  const priorContact=Boolean(latest);
  const suppressed=BLOCK_STATES.has(status)||p.opted_out===true;
  const reasons=[];
  if(usedContacts.has(emailKey))reasons.push('duplicate_contact_across_agents');
  if(usedOpportunities.has(prospectKey))reasons.push('duplicate_opportunity_across_agents');
  usedContacts.add(emailKey);
  usedOpportunities.add(prospectKey);
  const org=organizations.map.get(email);
  if(!organizations.valid)reasons.push('organization_registry_missing_or_ambiguous');
  else if(!org)reasons.push('organization_identity_unresolved');
  else if(org.state!=='clear')reasons.push('organization_contact_hold');
  const organizationPriorContact=!!org&&contactedOrganizations.has(org.key);
  if(organizationPriorContact)reasons.push('prior_organization_contact_requires_relationship_review');
  if(org){
   if(usedOrganizations.has(org.key))reasons.push('duplicate_organization_across_candidates');
   usedOrganizations.add(org.key);
  }
  if(suppressed)reasons.push('suppressed_or_customer_hold');
  if(event?.kind==='permanent_failure')reasons.push('operator_attested_dsn_hard_bounce_hold');
  if(event?.kind==='temporary_delay')reasons.push('operator_attested_dsn_delivery_delay_hold');
  if(bounceReviewKeys.has(emailKey))reasons.push('provider_bounce_review_required');
  if(recentUnresolvedBounces)reasons.push('unresolved_recent_bounce_review_required');
  if(priorContact)reasons.push('prior_contact_reconcile_before_new_outreach');
  if(cooldown)reasons.push('cooldown_active');
  if(p.unfulfilled_commitment===true)reasons.push('complete_customer_commitment_first');
  if(!provenComplete)reasons.push('quota_or_receipt_coverage_unverified');
  if(provenComplete&&coldRemaining<1)reasons.push('cold_outreach_quota_exhausted');
  if(!clean(p.source_ref)||!clean(p.pain_evidence_ref))reasons.push('insufficient_buying_signal_evidence');
  if(p.official_contact_verified!==true)reasons.push('contact_not_first_party_verified');
  if(p.provider_status_verified!==true)reasons.push('sender_account_not_verified');
  if(p.legal_requirements_verified!==true)reasons.push('legal_requirements_not_verified');
  if(p.delivery_scope_verified!==true)reasons.push('fulfillment_not_verified');
  if(p.passport_exact_message_permit_verified!==true)reasons.push('passport_permit_missing');
  // A permit record in source data is NOT a live Passport execution permit.
  keyedProspects.push({
    prospect_ref:digest(hmacKey,prospectKey),contact_ref:emailKey,source_ref_hash:clean(p.source_ref)?digest(hmacKey,clean(p.source_ref)):null,
    organization_ref:org?digest(hmacKey,'organization:'+org.key):null,
    organization_contact_state:org?.state||'unresolved',
    ledger_subject_fingerprint:org?.subject?fingerprint(org.subject):null,
    recognition_review:projectRecognitionReview(p.recognition_review,hmacKey),
    stage:latestBuyerReply?'replied':priorContact?'sent':stage,
    last_contact_ref:latest?'gmail:'+latest.id:null,
    last_contact_at:latest?new Date(latest.time).toISOString():null,
    latest_inbound_ref:latestBuyerReply?'gmail:'+latestBuyerReply.id:null,
    last_reply_at:latestBuyerReply?new Date(latestBuyerReply.time).toISOString():null,
    prior_contact:priorContact,prior_organization_contact:organizationPriorContact,contact_state:status,
    delivery_status_hold_ref:event?.dsn_ref||null,
    actionable_as_new_cold_target:reasons.length===0,
    reasons,send_authorized:false
  });
 }
 const inboxBuyerReplies=mail.filter(m=>m.direction==='inbound'&&!m.is_auto_reply&&!m.is_bounce).length;
 return {
  schema:'evercraft.systemia.gmail-reconciliation.v1',generated_at:now,
  record_coverage:{complete:historyComplete===true,valid:mail.length,invalid:invalid.length,
    invalid_reasons:[...new Set(invalid)]},
  quota:{provider_daily_cap:actualCap,rolling_24h_units:sentUnits,
    reply_reserve:reserve,cold_target:cold,cold_budget_remaining:provenComplete?coldRemaining:null,
    provider_units_remaining:provenComplete?providerRemaining:null,
    quota_verified:provenComplete,allow_unattended_sending:false},
  funnel:{research_candidates:prospects.length,matched_contact_rows:keyedProspects.length,
    verified_contact_rows:keyedProspects.filter(p=>p.reasons.every(x=>x!=='contact_not_first_party_verified')).length,
    outbound_messages:mail.filter(m=>m.direction==='outbound').length,
    inbound_non_auto_messages:inboxBuyerReplies,
    newly_paid_orders_verified:0},
  delivery_event_coverage:{accepted:acceptedDeliveryEvents,rejected:rejectedDeliveryEvents,
    hard_bounces:[...deliveryByContact.values()].filter(x=>x.kind==='permanent_failure').length,
    pending_delays:[...deliveryByContact.values()].filter(x=>x.kind==='temporary_delay').length,
    operator_asserted_evidence_only:true,provider_delivery_verified:false},
  bounce_review:{contacts_held:bounceReviewKeys.size,unresolved_notices:unresolvedBounces,
    unresolved_rolling_24h_notices:recentUnresolvedBounces,permanent_failure_inferred:false},
  prospects:keyedProspects,
  organization_registry_valid:organizations.valid,
  organization_registry_fingerprint:organizations.valid?fingerprint(JSON.stringify(organizationRegistry)):null,
  private_identifiers_exported:false,private_body_exported:false,
  provider_delivery_verified:false,customer_acceptance_verified:false,paid_revenue_verified:false,
  advisory_only:true,send_performed:false
 };
}

/** A separate, runtime-only readiness check for an exact message.
 * It does not replace the live Interaction Ledger/Passport/provider checks.
 */
export function checkOutboundCandidate({
 row,quota,sender={},message='',opportunity={},now=new Date().toISOString()
}={}){
 const reasons=[];
 if(!row||!quota?.quota_verified)reasons.push('gmail_quota_not_authoritatively_verified');
 if(!row?.actionable_as_new_cold_target)reasons.push(...(row?.reasons||['candidate_not_contact_ready']));
 if(!clean(message)||message.length<80)reasons.push('individual_message_required');
 if(!clean(opportunity.buyer_specific_opening))reasons.push('buyer_specific_opening_required');
 if(!clean(opportunity.fixed_scope_deliverables)||!clean(opportunity.verified_offer_ref))reasons.push('scope_and_proof_missing');
 // At reservation, row comes from the signed report. A pass here is still
 // not transport authorization; eventual transport must verify actual MIME bytes.
 reasons.push(...recognitionReasons(row?.recognition_review,message,opportunity));
 if(sender.spf_dkim_dmarc_verified!==true)reasons.push('sender_authentication_unverified');
 if(sender.postal_address_verified!==true||!clean(sender.postal_address))
   reasons.push('valid_postal_address_missing');
 if(sender.opt_out_functional_verified!==true||!clean(sender.opt_out_instructions))
   reasons.push('working_opt_out_missing');
 if(sender.suppression_current!==true)reasons.push('suppression_sync_missing');
 if(sender.bounce_health_verified!==true)reasons.push('deliverability_health_unverified');
 if(sender.hourly_owner_signoff!==true)reasons.push('recent_owner_quality_gate_missing');
 if(!Number.isFinite(Date.parse(now)))reasons.push('invalid_evaluation_time');
 return {
  decision:reasons.length?'hold':'candidate_passed_non_authoritative_preflight',
  reasons:[...new Set(reasons)],
  must_recheck_passport_ledger_and_gmail_before_send:true,
  ready_to_send:false,send_performed:false,
  message_sha256:clean(message)?fingerprint(message):null
 };
}
