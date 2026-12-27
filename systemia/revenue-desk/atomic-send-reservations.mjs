import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import { createHmac, createHash, timingSafeEqual, randomUUID } from 'node:crypto';
import { EvercraftInteractionLedger } from '../interaction-ledger/ledger.mjs';
import { checkOutboundCandidate } from './gmail-reconciliation.mjs';
import { refreshBinding, verifyMailbox } from './owned-gmail-binding.mjs';
import { reconcileVisualProviderReceipt } from './visual-provider-receipt.mjs';

// Owned PRIVATE single-filesystem reservation gate. No Gmail send action.
// Multiple agents must share exactly one stateDir and Passport/Interaction Ledger.
const OPAQUE=/^hmac256:[0-9a-f]{64}$/;
const MAX_SNAPSHOT_AGE_MS=5*60_000;
const DAY_MS=24*60*60_000;
const clean=v=>String(v??'').trim();
const sha=v=>'sha256:'+createHash('sha256').update(v).digest('hex');
function privateDir(dir){
 if(!dir||!path.isAbsolute(dir))throw Error('shared_absolute_private_state_dir_required');
 const segments=path.resolve(dir).split(path.sep).filter(Boolean);
 let current=path.parse(path.resolve(dir)).root;
 for(const segment of segments){
  current=path.join(current,segment);
  if(fs.existsSync(current)){
   const st=fs.lstatSync(current);
   if(st.isSymbolicLink())throw Error('symlink_in_private_path');
  }
 }
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const st=fs.lstatSync(dir);
 if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o077)!==0)
  throw Error('private_reservation_directory_permissions_invalid');
 return dir;
}
function readRecords(dir){
 const file=path.join(dir,'reservation-events.jsonl');
 if(!fs.existsSync(file))return [];
 const st=fs.lstatSync(file);
 if(!st.isFile()||st.isSymbolicLink()||(st.mode&0o077)!==0)
  throw Error('unsafe_reservation_ledger');
 return fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(line=>{
  const r=JSON.parse(line);
  // A tampered, truncated or partially upgraded row must never undercount
  // the shared 24-hour quota. Until provider finalization is implemented,
  // the only valid persisted event is an unconfirmed, single-recipient hold.
  if(r.schema!=='evercraft.systemia.outreach-reservation.v1'||
    !OPAQUE.test(r.contact_ref)||!OPAQUE.test(r.opportunity_ref)||
    (r.organization_ref!==undefined&&!OPAQUE.test(r.organization_ref))||
    typeof r.reservation_id!=='string'||!/^outreach_[0-9a-f-]{36}$/i.test(r.reservation_id)||
    typeof r.reserved_at!=='string'||!Number.isFinite(Date.parse(r.reserved_at))||
    r.units!==1||r.state!=='reserved_not_sent'||
    r.provider_confirmed!==false||r.send_performed!==false||
    typeof r.message_fingerprint!=='string'||!/^sha256:[0-9a-f]{64}$/i.test(r.message_fingerprint)||
    (r.mime_fingerprint!==undefined&&!/^sha256:[0-9a-f]{64}$/.test(r.mime_fingerprint))||
    (r.visual_fingerprint!==undefined&&!/^sha256:[0-9a-f]{64}$/.test(r.visual_fingerprint))||
    ((r.mime_fingerprint===undefined)!==(r.visual_fingerprint===undefined))||
    typeof r.passport_permit_id!=='string'||!r.passport_permit_id.startsWith('permit_outreach_')||
    typeof r.ledger_subject_ref!=='string'||!/^contact:[A-Za-z0-9_.:-]{1,120}$/.test(r.ledger_subject_ref)||
    typeof r.actor_ref!=='string'||!r.actor_ref.includes(':')||r.actor_ref.includes('@'))
   throw Error('corrupt_outreach_reservation_record');
  return r;
 });
}
function appendRecord(dir,record){
 const fd=fs.openSync(path.join(dir,'reservation-events.jsonl'),'a',0o600);
 try{fs.writeSync(fd,JSON.stringify(record)+'\n');fs.fsyncSync(fd);}
 finally{fs.closeSync(fd);}
}
function signedSnapshot(report,proof,{secretFile,nowMs}){
 if(!secretFile||!path.isAbsolute(secretFile))throw Error('gmail_coverage_signer_key_required');
 const st=fs.lstatSync(secretFile);
 if(!st.isFile()||st.isSymbolicLink()||(st.mode&0o077)!==0)throw Error('gmail_coverage_key_permissions_invalid');
 const key=fs.readFileSync(secretFile);
 if(key.length<32)throw Error('gmail_coverage_key_too_short');
 const mark=clean(proof?.hmac_sha256);
 if(!/^[0-9a-f]{64}$/.test(mark))throw Error('gmail_coverage_signature_missing');
 const expected=createHmac('sha256',key).update(JSON.stringify(report)).digest();
 const actual=Buffer.from(mark,'hex');
 if(!timingSafeEqual(expected,actual))throw Error('gmail_coverage_signature_invalid');
 const at=Date.parse(report.generated_at);
 if(!Number.isFinite(at)||at>nowMs||nowMs-at>MAX_SNAPSHOT_AGE_MS)
  throw Error('gmail_coverage_snapshot_stale');
 if(report.record_coverage?.complete!==true||report.record_coverage?.invalid!==0||
    report.quota?.quota_verified!==true)throw Error('gmail_coverage_unverified');
 return at;
}
function requireInt(n,name){if(!Number.isSafeInteger(n)||n<0)throw Error(name+'_invalid');return n;}

/** The report must be signed by a trusted OWNED adapter after genuine full
 * Gmail history coverage. A caller-supplied flag is not proof.
 * This function NEVER invokes Gmail and does not finalize or send email. */
export function reserveColdOutreach({
 stateDir,ledger,report,reportProof,coverageSecretFile,prospect,opportunityRef,
 subjectRef,actorRef,subject,body,sender={},opportunity={},now=new Date().toISOString()
}={}){
 if(!(ledger instanceof EvercraftInteractionLedger))throw Error('owned_interaction_ledger_required');
 const at=Date.parse(now);
 if(!Number.isFinite(at))throw Error('reservation_time_invalid');
 if(!OPAQUE.test(prospect?.contact_ref||'')||!OPAQUE.test(opportunityRef||''))
  throw Error('opaque_contact_and_opportunity_required');
 if(!/^contact:[A-Za-z0-9_.:-]{1,120}$/.test(subjectRef||'')||!/[A-Za-z0-9]+:[A-Za-z0-9_.:-]{1,120}$/.test(actorRef||'')||String(actorRef).includes('@'))
  throw Error('passport_actor_and_opaque_contact_resource_required');
 if(!clean(subject)||!clean(body))throw Error('exact_email_required');
 if(!body.includes(clean(sender.postal_address))||!clean(sender.postal_address)||
    !body.includes(clean(sender.opt_out_instructions))||!clean(sender.opt_out_instructions))
  throw Error('legal_footer_missing_from_exact_body');
 if(report?.generated_at!==now && Math.abs(Date.parse(report?.generated_at)-at)>MAX_SNAPSHOT_AGE_MS)
  throw Error('snapshot_outside_reservation_window');
 const signedAt=signedSnapshot(report,reportProof,{secretFile:coverageSecretFile,nowMs:at});
 // Use the authenticated row, never a caller-supplied readiness flag.
 // A second row sharing either identity is ambiguous and must hold.
 const matching=Array.isArray(report.prospects)?report.prospects.filter(row=>
   row?.contact_ref===prospect.contact_ref||row?.prospect_ref===opportunityRef):[];
 if(matching.length!==1||matching[0].contact_ref!==prospect.contact_ref||
    matching[0].prospect_ref!==opportunityRef)
  return {state:'held',reasons:['signed_contact_or_opportunity_unresolved'],send_performed:false};
 const verifiedProspect=matching[0];
 if(report.organization_registry_valid!==true||
    !OPAQUE.test(verifiedProspect.organization_ref||'')||
    verifiedProspect.organization_contact_state!=='clear')
  return {state:'held',reasons:['signed_organization_identity_or_hold'],send_performed:false};
 if(verifiedProspect.prior_organization_contact!==false||verifiedProspect.actionable_as_new_cold_target!==true||
    !Array.isArray(verifiedProspect.reasons)||verifiedProspect.reasons.length!==0||
    ['opted_out','bounced','blocked','do_not_contact','customer_hold','declined'].includes(verifiedProspect.contact_state))
  return {state:'held',reasons:['signed_contact_preference_or_readiness_hold'],send_performed:false};
 // The signed Gmail mailbox must bind to the same Passport contact,
 // not a separately caller-selected clear subject.
 if(verifiedProspect.ledger_subject_fingerprint!==sha(subjectRef))
  return {state:'held',reasons:['signed_ledger_subject_binding_missing_or_mismatch'],send_performed:false};
 const q=report.quota;
 const providerCap=requireInt(q.provider_daily_cap,'provider_cap');
 const sent=requireInt(q.rolling_24h_units,'gmail_sent_units');
 const reserve=requireInt(q.reply_reserve,'reply_reserve');
 const maxCold=Math.min(400,requireInt(q.cold_target,'cold_target'),providerCap-reserve);
 if(providerCap<reserve||maxCold<1)throw Error('insufficient_provider_capacity');
 const exactMessage=subject+'\n\n'+body;
 const permitCheck=checkOutboundCandidate({row:verifiedProspect,quota:q,sender,message:exactMessage,opportunity,now});
 if(permitCheck.decision!=='candidate_passed_non_authoritative_preflight')
  return {state:'held',reasons:permitCheck.reasons,send_performed:false};
 const dir=privateDir(stateDir),lock=path.join(dir,'.reservation-lock');
 try{fs.mkdirSync(lock,{mode:0o700});}
 catch(e){if(e.code==='EEXIST')return {state:'held',reasons:['reservation_lock_busy_or_stale'],send_performed:false};throw e;}
 try{
  // Fail closed if the canonical private ledger registry differs from
  // the exact signed reconciliation revision. Do not trust stale clearance.
  let currentRegistry;
  try{
   const file=ledger.organizationRegistryFile;
   const st=fs.lstatSync(file);
   if(!st.isFile()||st.isSymbolicLink()||(st.mode&0o077)!==0)throw Error('unsafe_registry');
   currentRegistry=JSON.parse(fs.readFileSync(file,'utf8')).organizations;
   if(!Array.isArray(currentRegistry)||
      report.organization_registry_fingerprint!==sha(JSON.stringify(currentRegistry)))
    throw Error('registry_revision_mismatch');
  }catch{
   return {state:'held',reasons:['organization_registry_revision_unverified'],send_performed:false};
  }
  const entries=readRecords(dir);
  // Prevent replay across Grok/Harbor/Saban, even if Gmail sends have not yet
  // appeared in a new export or an agent changes its "prospect_key".
  if(entries.some(e=>e.contact_ref===prospect.contact_ref||e.opportunity_ref===opportunityRef))
   return {state:'held',reasons:['contact_or_opportunity_already_reserved'],send_performed:false};
  // Legacy reservations remain visible to audit but cannot establish
  // organization coverage. Never infer, delete or silently migrate them.
  if(entries.some(e=>e.organization_ref===undefined))
   return {state:'held',reasons:['legacy_reservation_organization_unresolved'],send_performed:false};
  if(entries.some(e=>e.organization_ref===verifiedProspect.organization_ref))
   return {state:'held',reasons:['organization_already_reserved'],send_performed:false};
  if(entries.some(e=>Date.parse(e.reserved_at)>at))
   return {state:'held',reasons:['clock_rollback_or_future_record'],send_performed:false};
  // Count all recent unsynced reservations conservatively, in addition to
  // provider actual sends. Never treat the 100 closing slots as cold capacity.
  const recent=entries.filter(e=>at-Date.parse(e.reserved_at)<DAY_MS);
  const unsynced=recent.filter(e=>Date.parse(e.reserved_at)>=signedAt||e.provider_confirmed!==true);
  const alreadyReserved=unsynced.reduce((n,e)=>n+e.units,0);
  if(sent+alreadyReserved>=maxCold||sent+alreadyReserved>=providerCap-reserve)
   return {state:'held',reasons:['cold_outreach_budget_exhausted'],send_performed:false};
  const id='outreach_'+randomUUID();
  // Independently authorize the exact message with the existing Passport
  // and Interaction Ledger. This is done UNDER the shared reservation lock.
  const prepared=ledger.prepareContactPermit({
   subject_ref:subjectRef,actor_ref:actorRef,channel:'email',
   content:exactMessage,at:now,permit_id:'permit_'+id,
   permit_idempotency_key:'permit:'+id,permit_ttl_seconds:300,
   minimum_cooldown_minutes:72*60,
  });
  if(prepared.state!=='permit_minted'||prepared.preflight?.decision!=='allow')
   return {state:'held',reasons:prepared.preflight?.reasons||['passport_permit_not_minted'],send_performed:false};
  const row={
   schema:'evercraft.systemia.outreach-reservation.v1',
   reservation_id:id,contact_ref:prospect.contact_ref,opportunity_ref:opportunityRef,
   organization_ref:verifiedProspect.organization_ref,
   ledger_subject_ref:subjectRef,actor_ref:actorRef,
   message_fingerprint:sha(exactMessage),
   mime_fingerprint:verifiedProspect.recognition_review.mime_sha256,
   visual_fingerprint:verifiedProspect.recognition_review.visual_sha256,
   passport_permit_id:prepared.permit.permit_id,
   reserved_at:now,units:1,state:'reserved_not_sent',
   provider_confirmed:false,send_performed:false
  };
  appendRecord(dir,row);
  return {state:'reserved_not_sent',reservation_id:id,permit_id:row.passport_permit_id,
   message_fingerprint:row.message_fingerprint,mime_fingerprint:row.mime_fingerprint,
   visual_fingerprint:row.visual_fingerprint,send_performed:false,
   authority:'requires_second_stage_provider_and_passport_recheck'};
 }finally{fs.rmdirSync(lock);}
}

export function inspectReservations({stateDir}={}){
 const data=readRecords(privateDir(stateDir));
 return {schema:'evercraft.systemia.reservation-audit.v1',
  count:data.length,pending:data.filter(x=>!x.provider_confirmed).length,
  confirmed:data.filter(x=>x.provider_confirmed).length,
  legacy_organization_unresolved:data.filter(x=>x.organization_ref===undefined).length,
  send_performed:false,identifiers_exported:false};
}

/** Owner-private, non-dispatch queue review. It is intentionally not a
 * release, cancellation, provider queue enumeration, or dispatch operation.
 * A missing reservation file is UNKNOWN, never an empty verified queue.
 * The returned opaque IDs stay in the owner-private runtime. */
export function reviewSuspendedReservations({stateDir,ledger}={}){
 if(!(ledger instanceof EvercraftInteractionLedger))throw Error('owned_interaction_ledger_required');
 if(!stateDir||!path.isAbsolute(stateDir)||!fs.existsSync(stateDir))
  throw Error('existing_private_reservation_directory_required');
 const dir=privateDir(stateDir),lock=path.join(dir,'.reservation-lock');
 const held=(reason)=>({schema:'evercraft.systemia.suspended-reservation-review.v1',
  state:'coverage_unknown',reason,reservations_reviewed:null,cancellation_candidates:null,
  provider_queue_coverage:false,provider_cancellations_performed:0,
  dispatch_authorized:false,send_performed:false,rows:[]});
 try{fs.mkdirSync(lock,{mode:0o700});}
 catch(e){if(e.code==='EEXIST')return held('reservation_lock_busy_or_stale');throw e;}
 try{
  if(!fs.existsSync(path.join(dir,'reservation-events.jsonl')))
   return held('reservation_journal_missing');
  const entries=readRecords(dir);
  const seen=new Set();
  const rows=[];
  for(const row of entries){
   if(seen.has(row.reservation_id))throw Error('duplicate_reservation_identity');
   seen.add(row.reservation_id);
   // The historical founder-wide outbound pause was lifted; this adapter is
   // still review-only because there is no second-stage authenticated dispatch
   // + provider receipt finalization. Never call that an active blanket ban.
   const reasons=['second_stage_provider_dispatch_not_implemented'];
   if(row.organization_ref===undefined)reasons.push('legacy_reservation_organization_unresolved');
   try{
    const input={subject_ref:row.ledger_subject_ref,actor_ref:row.actor_ref,
     channel:'email',content_fingerprint:row.message_fingerprint};
    // Preserve the original cold-outreach 72-hour cooldown; the generic
    // ledger recheck has a shorter default and cannot replace this check.
    const relationship=ledger.preflightContact({...input,minimum_cooldown_minutes:72*60});
    const permit=ledger.recheckContactBeforeDispatch({...input,permit_id:row.passport_permit_id});
    reasons.push(...relationship.reasons,...permit.reasons);
   }catch{reasons.push('current_contact_authority_unverified');}
   rows.push({reservation_id:row.reservation_id,state:'quarantine_review_required',
    reasons:[...new Set(reasons)],dispatch_authorized:false,
    provider_cancellation_verified:false});
  }
  const reasonCounts={};
  for(const row of rows)for(const reason of row.reasons)
   reasonCounts[reason]=(reasonCounts[reason]||0)+1;
  return {schema:'evercraft.systemia.suspended-reservation-review.v1',
   state:'local_reservations_reviewed_dispatch_unavailable',observed_at:new Date().toISOString(),
   reservations_reviewed:rows.length,cancellation_candidates:rows.length,
   reason_counts:reasonCounts,provider_queue_coverage:false,
   provider_cancellations_performed:0,dispatch_authorized:false,send_performed:false,rows};
 }finally{fs.rmdirSync(lock);}
}

// Non-dispatch handoff: prove the actual reviewed bytes still match the shared
// reservation and current relationship. No provider calls or journal writes.
function reviewVisualPackage({stateDir,ledger,reservationId,raw,image,sender,recipient,subject,body,alt}={},claim=false,dispatchReview=null){
 if(!(ledger instanceof EvercraftInteractionLedger))throw Error('owned_interaction_ledger_required');
 if(!Buffer.isBuffer(raw)||raw.length>4*1024*1024||!Buffer.isBuffer(image)||image.length>1048576)throw Error('visual_package_budget_hold');
 if(!stateDir||!path.isAbsolute(stateDir)||!fs.existsSync(stateDir))throw Error('existing_private_reservation_directory_required');
 const dir=privateDir(stateDir),lock=path.join(dir,'.reservation-lock');
 const held=reason=>({state:'held',reason,dispatch_authorized:false,send_performed:false});
 try{fs.mkdirSync(lock,{mode:0o700});}catch(e){if(e.code==='EEXIST')return held('reservation_lock_busy_or_stale');throw e;}
 try{
  const rows=readRecords(dir).filter(r=>r.reservation_id===reservationId);
  if(rows.length!==1)return held('reservation_identity_hold');
  const row=rows[0];
  if(!row.mime_fingerprint||!row.visual_fingerprint)return held('legacy_visual_review_missing');
  if(sha(raw)!==row.mime_fingerprint||sha(image)!==row.visual_fingerprint||sha(subject+'\n\n'+body)!==row.message_fingerprint)return held('reserved_visual_fingerprint_mismatch');
  // Resolve the current private registry binding, not an arbitrary recipient
  // passed by a caller with an otherwise valid message fingerprint.
  try{
   const file=ledger.organizationRegistryFile,st=fs.lstatSync(file);
   if(!st.isFile()||st.isSymbolicLink()||(st.mode&0o077))return held('recipient_registry_hold');
   const orgs=JSON.parse(fs.readFileSync(file,'utf8')).organizations;
   const matches=orgs.flatMap(o=>(o.contact_bindings??[]).filter(b=>b.subject_ref===row.ledger_subject_ref).map(b=>({o,b})));
   if(matches.length!==1||matches[0].o.state!=='clear'||typeof recipient!=='string'||matches[0].b.email.toLowerCase()!==recipient.toLowerCase())return held('recipient_registry_hold');
  }catch{return held('recipient_registry_hold')}
  const here=path.dirname(fileURLToPath(import.meta.url));
  const script="import sys,json,base64; sys.path.insert(0,sys.argv[1]); from visual_message_package import verify_visual_package; d=json.load(sys.stdin); print(json.dumps(verify_visual_package(base64.b64decode(d['raw']),d['sender'],d['recipient'],d['subject'],d['body'],base64.b64decode(d['image']),d['alt'])))";
  const p=spawnSync('python3',['-I','-c',script,here],{input:JSON.stringify({raw:raw.toString('base64'),image:image.toString('base64'),sender,recipient,subject,body,alt}),encoding:'utf8',timeout:10000,maxBuffer:16384});
  if(p.error||p.status!==0)return held('visual_mime_verification_hold');
  let proof;try{proof=JSON.parse(p.stdout)}catch{return held('visual_mime_verification_hold')}
  if(proof.mime_verified!==true||proof.mime_sha256!==row.mime_fingerprint||proof.visual_sha256!==row.visual_fingerprint||proof.message_sha256!==row.message_fingerprint||proof.send_authority!==false)return held('visual_mime_verification_hold');
  const input={subject_ref:row.ledger_subject_ref,actor_ref:row.actor_ref,channel:'email',content_fingerprint:row.message_fingerprint};
  if(ledger.preflightContact({...input,minimum_cooldown_minutes:72*60}).decision!=='allow'||ledger.recheckContactBeforeDispatch({...input,permit_id:row.passport_permit_id}).decision!=='allow')return held('current_contact_authority_hold');
  if(claim){
   if(fs.lstatSync(dir).uid!==process.getuid())return held('attempt_directory_owner_hold');
   const attemptFile=path.join(dir,row.reservation_id+'.attempt.json');
   const responseFile=path.join(dir,row.reservation_id+'.provider-id.json');
   if(fs.existsSync(attemptFile)||fs.existsSync(responseFile))return held('prior_attempt_requires_reconciliation');
   const at=new Date().toISOString();
   if(dispatchReview){
    const nowMs=Date.parse(at),{report,reportProof,coverageSecretFile,senderReview,opportunity}=dispatchReview;
    signedSnapshot(report,reportProof,{secretFile:coverageSecretFile,nowMs});
    const matches=Array.isArray(report.prospects)?report.prospects.filter(p=>p.contact_ref===row.contact_ref||p.prospect_ref===row.opportunity_ref):[];
    const target=matches[0];
    if(matches.length!==1||target.contact_ref!==row.contact_ref||target.prospect_ref!==row.opportunity_ref||target.organization_ref!==row.organization_ref||target.ledger_subject_fingerprint!==sha(row.ledger_subject_ref)||report.organization_registry_valid!==true||target.organization_contact_state!=='clear'||target.prior_organization_contact!==false||target.actionable_as_new_cold_target!==true||!Array.isArray(target.reasons)||target.reasons.length||['opted_out','bounced','blocked','do_not_contact','customer_hold','declined'].includes(target.contact_state))return held('dispatch_contact_review_hold');
    const registry=JSON.parse(fs.readFileSync(ledger.organizationRegistryFile,'utf8')).organizations;
    if(report.organization_registry_fingerprint!==sha(JSON.stringify(registry)))return held('dispatch_registry_revision_hold');
    if(target.recognition_review?.message_sha256!==row.message_fingerprint||target.recognition_review?.mime_sha256!==row.mime_fingerprint||target.recognition_review?.visual_sha256!==row.visual_fingerprint)return held('dispatch_signed_package_hold');
    if(!clean(senderReview?.postal_address)||!body.includes(clean(senderReview.postal_address))||!clean(senderReview?.opt_out_instructions)||!body.includes(clean(senderReview.opt_out_instructions)))return held('dispatch_legal_footer_hold');
    if(checkOutboundCandidate({row:target,quota:report.quota,sender:senderReview,message:subject+'\n\n'+body,opportunity,now:at}).decision!=='candidate_passed_non_authoritative_preflight')return held('dispatch_sender_or_review_hold');
    const q=report.quota,cap=requireInt(q.provider_daily_cap,'provider_cap'),replyReserve=requireInt(q.reply_reserve,'reply_reserve'),sent=requireInt(q.rolling_24h_units,'gmail_sent_units'),maxCold=Math.min(400,requireInt(q.cold_target,'cold_target'),cap-replyReserve);
    const entries=readRecords(dir);
    if(entries.some(e=>Date.parse(e.reserved_at)>nowMs))return held('dispatch_reservation_clock_hold');
    // Count every recent reservation, including this one. No release of
    // uncertain or confirmed units based solely on local markers.
    const recent=entries.filter(e=>nowMs-Date.parse(e.reserved_at)<DAY_MS).reduce((n,e)=>n+e.units,0);
    if(sent+recent>maxCold||sent+recent>cap-replyReserve)return held('dispatch_quota_hold');
   }
   const permit=ledger.passport.getActionPermitState(row.passport_permit_id,{at});
   if(!permit.active||permit.request_fingerprint!==row.message_fingerprint)return held('current_contact_authority_hold');
   const record={schema:'evercraft.revenue.visual-attempt-custody.v1',reservation_id:row.reservation_id,attempted_at:at,
    state:'provider_outcome_unknown',message_fingerprint:row.message_fingerprint,mime_fingerprint:row.mime_fingerprint,
    visual_fingerprint:row.visual_fingerprint,passport_permit_id:row.passport_permit_id};
   exclusivePrivateRecord(attemptFile,record);
   return {schema:record.schema,state:record.state,attempt_claimed:true,dispatch_authorized:false,send_performed:false,automatic_retry:false};
  }
  return {schema:'evercraft.revenue.reserved-visual-review.v1',state:'exact_package_reviewed_not_dispatched',mime_verified:true,relationship_rechecked:true,dispatch_authorized:false,send_performed:false,provider_write_performed:false};
 }finally{fs.rmdirSync(lock)}
}

// These helpers run only inside the existing shared reservation lock.
// Durable claim is a conservative hold, never a permit or a send.
function syncDirectory(dir){
 const fd=fs.openSync(dir,fs.constants.O_RDONLY|fs.constants.O_DIRECTORY|fs.constants.O_NOFOLLOW);
 try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
function exclusivePrivateRecord(file,record){
 const fd=fs.openSync(file,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL|fs.constants.O_NOFOLLOW,0o600);
 try{fs.writeFileSync(fd,JSON.stringify(record)+'\n');fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
 syncDirectory(path.dirname(file));
}
function privateRecord(file){
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const st=fs.fstatSync(fd);
  if(!st.isFile()||st.uid!==process.getuid()||(st.mode&0o077)||st.size>32768)throw Error('attempt_custody_file_hold');
  return JSON.parse(fs.readFileSync(fd,'utf8'));
 }finally{fs.closeSync(fd)}
}
export function reviewReservedVisualPackage(input){return reviewVisualPackage(input,false)}
// Future owner-authorized adapter only: claim immediately before its sole
// provider operation. An abandoned claim remains UNKNOWN, not reusable.
export function claimReservedVisualAttempt(input){
 if(input?.acknowledgment!=='CLAIM_ONCE_NO_AUTOMATIC_RETRY')throw Error('attempt_acknowledgment_required');
 return reviewVisualPackage(input,true);
}
function withAttempt({stateDir,reservationId},fn){
 if(!/^outreach_[0-9a-f-]{36}$/i.test(reservationId??'')||!stateDir||!path.isAbsolute(stateDir)||!fs.existsSync(stateDir))throw Error('attempt_identity_hold');
 const dir=privateDir(stateDir),st=fs.lstatSync(dir);
 if(st.uid!==process.getuid())throw Error('attempt_directory_owner_hold');
 const lock=path.join(dir,'.reservation-lock');
 try{fs.mkdirSync(lock,{mode:0o700})}catch(e){if(e.code==='EEXIST')return {state:'held',reason:'reservation_lock_busy_or_stale',dispatch_authorized:false};throw e;}
 try{
  const rows=readRecords(dir).filter(r=>r.reservation_id===reservationId);
  if(rows.length!==1)throw Error('attempt_reservation_hold');
  const row=rows[0],attempt=privateRecord(path.join(dir,reservationId+'.attempt.json'));
  if(attempt.schema!=='evercraft.revenue.visual-attempt-custody.v1'||attempt.reservation_id!==reservationId||attempt.state!=='provider_outcome_unknown'||attempt.passport_permit_id!==row.passport_permit_id||!Number.isFinite(Date.parse(attempt.attempted_at))||Date.parse(attempt.attempted_at)<Date.parse(row.reserved_at)||Date.parse(attempt.attempted_at)>Date.now()||!['message_fingerprint','mime_fingerprint','visual_fingerprint'].every(k=>typeof row[k]==='string'&&attempt[k]===row[k]))throw Error('attempt_custody_mismatch');
  return fn(dir,row,attempt);
 }finally{fs.rmdirSync(lock)}
}
// Called by the future trusted adapter with its actual provider response.
// This ID is unverified evidence, not success. No provider operation here.
export function recordReservedVisualProviderId(input){
 if(input?.acknowledgment!=='RECORD_OBSERVED_PROVIDER_ID'||typeof input.providerMessageId!=='string'||! /^[A-Za-z0-9_-]{1,256}$/.test(input.providerMessageId))throw Error('attempt_provider_id_hold');
 return withAttempt(input,(dir,row,attempt)=>{
  const file=path.join(dir,row.reservation_id+'.provider-id.json');
  const record={schema:'evercraft.revenue.visual-provider-id-custody.v1',reservation_id:row.reservation_id,attempt_fingerprint:sha(JSON.stringify(attempt)),provider_message_id:input.providerMessageId};
  if(fs.existsSync(file)){
   const prior=privateRecord(file);
   if(JSON.stringify(prior)!==JSON.stringify(record))throw Error('attempt_provider_id_conflict');
   return {state:'provider_id_recorded_unverified',duplicate_record:true,dispatch_authorized:false,automatic_retry:false};
  }
  // Prevent assigning a provider message to multiple reservations.
  for(const name of fs.readdirSync(dir).filter(n=>/^outreach_[0-9a-f-]{36}\.provider-id\.json$/i.test(n))){
   if(privateRecord(path.join(dir,name)).provider_message_id===input.providerMessageId)throw Error('attempt_provider_id_already_bound');
  }
  exclusivePrivateRecord(file,record);
  return {state:'provider_id_recorded_unverified',duplicate_record:false,dispatch_authorized:false,automatic_retry:false};
 });
}
export function readReservedVisualProviderIntent(input){
 return withAttempt(input,(dir,row,attempt)=>{
  const file=path.join(dir,row.reservation_id+'.provider-id.json');
  if(!fs.existsSync(file))return {state:'provider_outcome_unknown',automatic_retry:false,dispatch_authorized:false};
  const record=privateRecord(file);
  if(record.schema!=='evercraft.revenue.visual-provider-id-custody.v1'||record.reservation_id!==row.reservation_id||record.attempt_fingerprint!==sha(JSON.stringify(attempt))||typeof record.provider_message_id!=='string'||! /^[A-Za-z0-9_-]{1,256}$/.test(record.provider_message_id))throw Error('attempt_provider_custody_mismatch');
  return {schema:'evercraft.revenue.visual-provider-intent.v1',reservation_id:row.reservation_id,attempted_at:attempt.attempted_at,provider_message_id:record.provider_message_id,message_fingerprint:row.message_fingerprint,mime_fingerprint:row.mime_fingerprint,visual_fingerprint:row.visual_fingerprint};
 });
}

// Read-only Gmail reconciliation followed by local, idempotent ledger finalization.
// The owned runtime supplies its existing private client/binding. No external
// send, quota release, or retry of an uncertain provider operation is performed.
export async function finalizeReservedVisualReceipt(input={}){
 if(input.acknowledgment!=='FINALIZE_VERIFIED_PROVIDER_RECEIPT'||!(input.ledger instanceof EvercraftInteractionLedger))throw Error('receipt_finalization_authority_hold');
 const {stateDir,reservationId,ledger,client,binding,raw,image,sender,recipient,subject,body,alt,fetchImpl=globalThis.fetch}=input;
 const key={stateDir,reservationId};
 const intent=readReservedVisualProviderIntent(key);
 if(intent.schema!=='evercraft.revenue.visual-provider-intent.v1')return {state:'held',reason:intent.reason??'provider_outcome_unknown',automatic_retry:false,dispatch_authorized:false};
 // Never accept a caller-asserted SENT flag or prebuilt receipt.
 const token=await refreshBinding({client,binding,expectedMailbox:sender,fetchImpl,requireExplicitScope:true});
 const receipt=await reconcileVisualProviderReceipt({accessToken:token,mailbox:sender,intent,raw,image,sender,recipient,subject,body,alt,fetchImpl});
 return withAttempt(key,(dir,row,attempt)=>{
  // Recheck private custody after the network read, under the same lock.
  const provider=privateRecord(path.join(dir,reservationId+'.provider-id.json'));
  if(provider.schema!=='evercraft.revenue.visual-provider-id-custody.v1'||provider.reservation_id!==reservationId||provider.attempt_fingerprint!==sha(JSON.stringify(attempt))||provider.provider_message_id!==intent.provider_message_id||
     attempt.attempted_at!==intent.attempted_at||!['message_fingerprint','mime_fingerprint','visual_fingerprint'].every(k=>intent[k]===row[k])||
     receipt.reservation_id!==reservationId||receipt.provider_message_id!==provider.provider_message_id||receipt.message_sha256!==row.message_fingerprint||receipt.approved_mime_sha256!==row.mime_fingerprint||receipt.visual_sha256!==row.visual_fingerprint||receipt.provider_sent_verified!==true||receipt.semantic_mime_verified!==true)throw Error('receipt_finalization_custody_hold');
  // Gmail may report a whole-second timestamp. Never predate the durable
  // attempt or pretend a late send occurred while its permit was valid.
  const occurredMs=Math.max(Date.parse(attempt.attempted_at),Date.parse(receipt.provider_recorded_at));
  if(!Number.isFinite(occurredMs)||occurredMs>Date.now())throw Error('receipt_finalization_clock_hold');
  const occurredAt=new Date(occurredMs).toISOString();
  const record={schema:'evercraft.revenue.verified-provider-custody.v1',attempt_fingerprint:sha(JSON.stringify(attempt)),provider_id_fingerprint:sha(JSON.stringify(provider)),occurred_at:occurredAt,receipt};
  const file=path.join(dir,reservationId+'.verified-receipt.json');
  if(fs.existsSync(file)){
   if(JSON.stringify(privateRecord(file))!==JSON.stringify(record))throw Error('receipt_finalization_evidence_conflict');
  }else exclusivePrivateRecord(file,record);
  const evidence='gmail-receipt:'+sha(JSON.stringify(record));
  // Stable keys allow the same receipt to finish after a crash between
  // Passport consumption and Interaction Ledger event recording.
  const result=ledger.finalizePermittedContact({subject_ref:row.ledger_subject_ref,actor_ref:row.actor_ref,channel:'email',content_fingerprint:row.message_fingerprint,
   provider_evidence_ref:evidence,occurred_at:occurredAt,permit_id:row.passport_permit_id,
   permit_consumption_idempotency_key:'visual-consume:'+reservationId,interaction_idempotency_key:'visual-interaction:'+reservationId});
  if(result.state!=='finalized'||result.outbound_recorded!==true||result.provider_evidence_ref!==evidence)throw Error('receipt_finalization_ledger_hold');
  const marker={schema:'evercraft.revenue.visual-finalization.v1',reservation_id:reservationId,receipt_fingerprint:sha(JSON.stringify(record)),provider_evidence_ref:evidence,occurred_at:occurredAt};
  const markerFile=path.join(dir,reservationId+'.finalized.json');
  const duplicate=fs.existsSync(markerFile);
  if(duplicate){
   if(JSON.stringify(privateRecord(markerFile))!==JSON.stringify(marker))throw Error('receipt_finalization_marker_conflict');
  }else exclusivePrivateRecord(markerFile,marker);
  return {schema:marker.schema,state:'provider_sent_and_interaction_recorded',duplicate_finalization:duplicate,provider_sent_verified:true,permit_consumed:true,outbound_recorded:true,delivery_verified:false,mobile_render_verified:false,provider_write_performed:false,automatic_retry:false,dispatch_authorized:false,quota_released:false};
 });
}

// Single-message adapter for a trusted owner-operated runtime. The caller must
// authenticate the owner and obtain exact recipient/package approval before
// invoking this function. An approval object alone is not owner authentication.
// No CLI, batch interface, resident send grant, scheduler, or retry loop.
export async function dispatchReservedVisualOnce(input={}){
 const {approval,temporarySendToken,client,binding,raw,image,sender,recipient,subject,body,alt,fetchImpl=globalThis.fetch}=input;
 if(!Buffer.isBuffer(raw)||!Buffer.isBuffer(image)||typeof temporarySendToken!=='string'||temporarySendToken.length<16||!approval||approval.schema!=='evercraft.revenue.owner-exact-dispatch.v1'||approval.reservation_id!==input.reservationId||approval.sender!==sender||approval.recipient!==recipient||approval.mime_sha256!==sha(raw)||approval.acknowledgment!=='SEND_EXACTLY_ONE_REVIEWED_MESSAGE')throw Error('dispatch_exact_approval_hold');
 const approvedAt=Date.parse(approval.approved_at);
 if(!Number.isFinite(approvedAt)||approvedAt>Date.now()||Date.now()-approvedAt>300000)throw Error('dispatch_approval_time_hold');
 // Freeze the caller's byte buffers before asynchronous network checks.
 const pkg={...input,raw:Buffer.from(raw),image:Buffer.from(image)};
 const gate=reviewReservedVisualPackage(pkg);
 if(gate.state!=='exact_package_reviewed_not_dispatched')return gate;
 const resident=await refreshBinding({client,binding,expectedMailbox:sender,fetchImpl,requireExplicitScope:true});
 if(resident===temporarySendToken)throw Error('dispatch_separate_send_grant_required');
 await verifyMailbox(temporarySendToken,sender,fetchImpl);
 if(Date.now()-approvedAt>300000)throw Error('dispatch_approval_time_hold');
 const claimed=reviewVisualPackage(pkg,true,{report:input.report,reportProof:input.reportProof,coverageSecretFile:input.coverageSecretFile,senderReview:input.senderReview,opportunity:input.opportunity});
 if(claimed.attempt_claimed!==true)return claimed;
 // Exactly one POST. Any error after the durable claim requires independent
 // reconciliation. Never clear the attempt or resend on this path.
 const unknown={state:'provider_outcome_unknown',automatic_retry:false,dispatch_authorized:false,delivery_verified:false};
 let response,result;
 try{
  response=await fetchImpl('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{method:'POST',headers:{Authorization:'Bearer '+temporarySendToken,Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({raw:pkg.raw.toString('base64url')}),redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok||!response.body)return unknown;
  const reader=response.body.getReader(),chunks=[];let n=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>32768)return unknown;chunks.push(Buffer.from(value));}}finally{await reader.cancel()}
  result=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if(typeof result?.id!=='string'||!/^[A-Za-z0-9_-]{1,256}$/.test(result.id)||!Array.isArray(result.labelIds)||!result.labelIds.includes('SENT')||result.labelIds.some(x=>['DRAFT','TRASH','SPAM'].includes(x)))return unknown;
  const observed=recordReservedVisualProviderId({stateDir:pkg.stateDir,reservationId:pkg.reservationId,providerMessageId:result.id,acknowledgment:'RECORD_OBSERVED_PROVIDER_ID'});
  if(observed.state!=='provider_id_recorded_unverified')return unknown;
 }catch{return unknown}
 try{
  return await finalizeReservedVisualReceipt({...pkg,acknowledgment:'FINALIZE_VERIFIED_PROVIDER_RECEIPT'});
 }catch{return {state:'provider_id_recorded_finalization_required',automatic_retry:false,dispatch_authorized:false,delivery_verified:false}}
}
