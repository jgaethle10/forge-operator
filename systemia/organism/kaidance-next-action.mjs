// One-company next-action handoff from already-produced KAIDANCE receipts.
// Read-only reconciliation. No worker dispatch, network, merchant write, PR or social send.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {readHostedOfferRegistry} from '../payments/hosted-link-settlement-bridge.mjs';
import {fileURLToPath} from 'node:url';
import {projectContributionQueue} from '../contribution-engine/review-queue.mjs';

const HASH=/^sha256:[a-f0-9]{64}$/;
const safeKey=/^[a-z0-9][a-z0-9-]{1,90}$/;
const hash=v=>'sha256:'+createHash('sha256').update(JSON.stringify(v)).digest('hex');
const SOURCE={
 contribution:{file:'contribution-engine/review-queue.json',
  schema:'evercraft.contribution.review-queue.v1'},
 paymentReview:{file:'payments/systemia-review-inbox.json',
  schema:'evercraft.systemia.hosted-payment-review-inbox.v1',timestamp_field:'generated_at'},
 worlds:{file:'kaidance-worlds-saban-review/latest.json',
  schema:'evercraft.kaidance.saban-world-review.v1'},
 candidate:{file:'kaidance-source-candidate/latest.json',
  schema:'evercraft.kaidance.code-improvement-beat.v1'},
 candidateProof:{file:'kaidance-source-candidate/candidate.json',
  schema:'evercraft.kaidance.source-repair-candidate.v1',timestamp_required:false},
 checkout:{file:'kaidance-offer-checkout/latest.json',
  schema:'evercraft.kaidance.offer-checkout-heartbeat.v1'},
 checkoutActions:{file:'kaidance-offer-checkout/actions.json',
  schema:'evercraft.payments.kaidance-heartbeat-actions.v1'}
};
const STATUS={fresh:'fresh',stale:'stale',missing:'missing',invalid:'invalid'};
const MAX_BYTES=256*1024,MAX_AGE_MS=15*60*1000;
function readSource(base,entry,now){
 const file=path.resolve(base,entry.file);
 try{
  const root=fs.realpathSync(base);
  const target=fs.realpathSync(file);
  if(!target.startsWith(root+path.sep)||
     fs.realpathSync(path.dirname(file))!==path.dirname(file))
   return {status:STATUS.invalid,reason:'untrusted_source_path'};
  const s=fs.lstatSync(file);
  if(!s.isFile()||s.isSymbolicLink()||(s.mode&0o077)!==0||
     s.size>MAX_BYTES)return {status:STATUS.invalid,reason:'untrusted_receipt_file'};
  const data=JSON.parse(fs.readFileSync(file,'utf8'));
  if(data?.schema!==entry.schema)return {status:STATUS.invalid,reason:'schema_mismatch'};
  if(entry.timestamp_required!==false){
   const age=new Date(now).getTime()-Date.parse(data[entry.timestamp_field||'observed_at']);
   if(!Number.isFinite(age)||age< -60000||age>(entry.max_age_ms??MAX_AGE_MS))
    return {status:STATUS.stale,reason:'receipt_not_current'};
  }
  return {status:STATUS.fresh,data};
 }catch(e){
  if(e?.code==='ENOENT')return {status:STATUS.missing,reason:'receipt_missing'};
  return {status:STATUS.invalid,reason:'receipt_unreadable'};
 }
}
function action(priority,work_key,lane_key,action_key,source,evidence_ref,authority){
 return {priority,work_key,lane_key,action_key,source,
  evidence_ref:evidence_ref||null,authority,dispatch_authorized:false};
}
function verifyCheckout(row,actions){
 if(row.status!=='fresh'||actions.status!=='fresh')return false;
 const a=actions.data,r=row.data;
 return a.candidate_count===a.actions?.length&&
   Array.isArray(a.actions)&&Array.isArray(a.proposed_checkout_placements)&&
   a.provider_write_authorized===false&&a.publisher_write_authorized===false&&
   r.changes_to_stripe_tax_settings===0&&r.sensitive_provider_data_exported===false&&
   a.observed_at===r.observed_at;
}
function verifyCandidate(row,proof){
 if(row.status!=='fresh'||proof.status!=='fresh')return false;
 const r=row.data,p=proof.data;
 return r.state==='candidate_proposed'&&r.red_green_proof===true&&
   HASH.test(r.candidate_digest||'')&&p.state==='candidate_proposed'&&
   p.candidate_digest===r.candidate_digest&&p.review_goal_key===r.current_review_goal&&
   p.red_green_proof?.postpatch_regression_passed===true&&
   p.red_green_proof?.prepatch_regression_failed===true&&
   p.red_green_proof?.tested_candidate_sha256===r.candidate_digest&&
   r.canonical_source_changes===0&&r.remote_prs_created===0&&
   p.publisher_authority_granted===false&&p.git_branch_created===false;
}
// Review-only: a local journal projection is NOT proof of current settlement,
// unfulfilled status, accepted scope, available resources, or permission to execute.
function checkPaymentReview(v,approvedAccountId,now){
 const at=Date.parse(v?.generated_at),age=new Date(now).getTime()-at;
 if(!/^acct_[A-Za-z0-9]+$/.test(approvedAccountId||'')||
    v?.merchant_account_id!==approvedAccountId||
    v.source!=='evercraft_payments_private_provider_journal'||
    !Number.isFinite(age)||age< -60000||age>MAX_AGE_MS||
    !Array.isArray(v.orders)||v.orders.length>1000||v.total!==v.orders.length||
    v.fulfillment_jobs_created!==0||v.customer_messages_sent!==0)return null;
 const offers=new Map(readHostedOfferRegistry(fileURLToPath(new URL('../../public/mesh/checkout-ready/verified-links.json',import.meta.url))).map(o=>[o.key,o]));
 const seen=new Set(),valid=[];
 for(const row of v.orders){
  const session=/^stripe:checkout:(cs_live_[A-Za-z0-9_]+)$/.exec(row?.provider_receipt_ref||'');
  const key=session?'hosted-'+createHash('sha256').update(JSON.stringify([approvedAccountId,session[1]])).digest('hex').slice(0,32):null;
  const offer=offers.get(row?.offer_key);
  if(!key||!offer||seen.has(key)||row.schema!=='evercraft.systemia.hosted-payment-review.v1'||
     row.canonical_payment_order_key!==key||row.review_key!=='review:'+key||
     row.merchant_account_id!==approvedAccountId||row.amount_cents!==offer.amount_cents||row.currency!=='usd'||
     !['payment_verified_scope_and_capacity_review_required','payment_reversal_attention_required'].includes(row.state)||
     row.customer_contact_present!==false||row.scope_accepted!==false||row.capacity_approved!==false||
     row.fulfillment_job_created!==false||row.entitlement_issued!==false||row.operator_action_required!==true||row.payout_verified!==false)return null;
  seen.add(key);valid.push({key,state:row.state});
 }
 if(v.paid_pending_scope_review!==valid.filter(x=>x.state==='payment_verified_scope_and_capacity_review_required').length||
    v.reversal_attention!==valid.filter(x=>x.state==='payment_reversal_attention_required').length)return null;
 return valid;
}
export function planKaidanceNextAction({
 now=new Date(),companyReport,companyQueue,sources={},previous=null,approvedAccountId=''
}={}){
 const at=new Date(now);
 if(!Number.isFinite(at.getTime()))throw Error('kaidance_next_action_clock_invalid');
 if(companyReport?.schema!=='evercraft.kaidance.company-heartbeat.v1'||
    companyQueue?.schema!=='evercraft.kaidance.company-heartbeat.queue.v1'||
    companyQueue.execution_authorized!==false)
  throw Error('kaidance_next_action_company_source_invalid');
 const observed=Date.parse(companyReport.observed_at);
 if(!Number.isFinite(observed)||Math.abs(at.getTime()-observed)>120000||
    companyQueue.observed_at!==companyReport.observed_at)
  throw Error('kaidance_next_action_company_clock_mismatch');
 const verified={};
 for(const key of Object.keys(SOURCE)){
  const v=sources[key];
  verified[key]=v?.status==='fresh'&&v.data?.schema===SOURCE[key].schema
   ?v:{status:v?.status==='stale'?'stale':
     v?.status==='invalid'?'invalid':'missing',reason:v?.reason||'not_observed'};
 }
 const choices=[];
 const sourceStatus=Object.fromEntries(Object.entries(verified)
  .map(([k,v])=>[k,v.status]));
 // Invalid trusted receipt families need reconciliation, never blind execution.
 for(const [key,value] of Object.entries(verified)){
  if(value.status==='invalid'){
   choices.push(action(0,'receipts:'+key+':investigate','systemia-core',
    'reconcile_untrusted_source_receipt',key,null,'existing_systemia_operator_review'));
  }
 }
 // Contribution candidates are local review receipts, never payment or admission.
 const contribution=verified.contribution;
 if(contribution.status==='fresh'){
  const {receipt_hash,...body}=contribution.data;
  const age=+at-Date.parse(body.observed_at);
  const rows=body.candidates;
  const seen=new Set();
  const valid=Number.isFinite(age)&&age>=0&&age<=MAX_AGE_MS&&
   body.execution_authorized===false&&HASH.test(receipt_hash||'')&&hash(body)===receipt_hash&&
   Array.isArray(rows)&&rows.length<=200&&Array.isArray(body.held)&&body.held.length+rows.length<=200&&
   Number.isSafeInteger(body.rejected)&&body.rejected>=0&&body.rejected+body.held.length+rows.length<=200&&
   rows.every(r=>{
    const m=typeof r?.source_url==='string'&&/^https:\/\/github\.com\/([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)\/issues\/([1-9][0-9]*)\/?$/.exec(r.source_url);
    if(!m||r.work_key!=='contribution:github:'+m[1].toLowerCase()+'/'+m[2].toLowerCase()+'#'+m[3]||
       seen.has(r.work_key)||!HASH.test(r.evidence_ref||'')||!Number.isSafeInteger(r.amount_minor)||r.amount_minor<=0||
       !/^[A-Z]{3}$/.test(r.currency||'')||r.next_action!=='verify_authoritative_evidence_and_review_scope'||
       r.authority!=='systemia_operator_review_required'||r.dispatch_authorized!==false||
       r.outreach_authorized!==false||r.payment_verified!==false)return false;
    seen.add(r.work_key);return true;
   })&&body.held.every(r=>r&&typeof r.work_key==='string'&&!seen.has(r.work_key));
  if(!valid){
   sourceStatus.contribution='invalid';
   choices.push(action(0,'receipts:contribution:investigate','systemia-core',
    'reconcile_untrusted_contribution_receipt','contribution',null,'existing_systemia_operator_review'));
  }else{
   for(const row of [...rows].sort((a,b)=>a.work_key.localeCompare(b.work_key)).slice(0,4))
    choices.push(action(3,row.work_key,'revenue','verify_authoritative_evidence_and_review_scope',
     'contribution',row.evidence_ref,'systemia_operator_review_required'));
  }
 }
 const paid=verified.paymentReview;
 if(paid.status==='fresh'){
  let rows=null;
  try{rows=checkPaymentReview(paid.data,approvedAccountId,at)}catch{}
  if(rows===null){
   sourceStatus.paymentReview='invalid';
   choices.push(action(0,'payments:review-inbox-reconcile','revenue',
    'reconcile_private_merchant_review_inbox','paymentReview',null,'existing_payments_review'));
  }else{
   for(const row of rows){
    const reversal=row.state==='payment_reversal_attention_required';
    // Only opaque order fingerprint leaves this private reader; no provider IDs.
    const opaque=hash([row.key,row.state]);
    choices.push(action(reversal?0:0.5,'payments:review:'+opaque.slice(7,31),'revenue',
     reversal?'hold_and_reconcile_reversed_payment':'reconcile_current_payment_scope_delivery_and_capacity_before_admission',
     'paymentReview',opaque,'existing_payments_review'));
   }
  }
 }
 const checkout=verified.checkout,checkoutActions=verified.checkoutActions;
 if(checkout.status==='fresh'&&checkoutActions.status==='fresh'){
  if(!verifyCheckout(checkout,checkoutActions)){
   choices.push(action(0,'checkout:receipt-mismatch','revenue',
    'reconcile_checkout_receipt_mismatch','checkout',null,
    'existing_systemia_operator_review'));
  }else{
   const readiness=checkout.data.readiness;
   if(readiness==='exact_link_candidates_verified'&&
      checkoutActions.data.proposed_checkout_placements.length){
    choices.push(action(1,'checkout:verified-candidates','revenue',
     'review_exact_links_for_existing_authorized_clip_distribution','checkout',
     'source:kaidance-offer-checkout/actions.json','existing_clip_and_payments_policy'));
   }else if(readiness==='held_exact_link_review'){
    choices.push(action(1,'checkout:held-links','revenue',
     'resolve_merchant_and_exact_link_mismatch','checkout',
     'source:kaidance-offer-checkout/latest.json','existing_payments_review'));
   }else if(readiness==='awaiting_current_clip_promotion_receipt'){
    choices.push(action(2,'checkout:clip-promotion-needed','revenue',
     'qualify_and_promote_source_offer_via_existing_clip_policy','checkout',
     'source:kaidance-offer-checkout/actions.json','existing_clip_publisher_only'));
   }else if(readiness==='awaiting_owned_stripe_read_credentials'){
    choices.push(action(2,'checkout:private-provider-readback-needed','revenue',
     'provision_owner_private_readonly_merchant_binding','checkout',
     'source:kaidance-offer-checkout/latest.json','owner_private_config_only'));
   }
  }
 }
 const worlds=verified.worlds;
 if(worlds.status==='fresh'){
  const w=worlds.data;
  if(w.operator_reconciliation_required===true||w.local_readonly_completed!==true){
   choices.push(action(0,'worlds:goal-reconciliation','worlds',
    'reconcile_persisted_saban_goal_before_replay','worlds',
    HASH.test(w.source_fingerprint||'')?w.source_fingerprint:null,
    'existing_systemia_operator_review'));
  }
 }
 const candidate=verified.candidate,proof=verified.candidateProof;
 if(candidate.status==='fresh'){
  const c=candidate.data;
  if(c.state==='candidate_proposed'){
   if(!verifyCandidate(candidate,proof)){
    choices.push(action(0,'worlds:invalid-code-candidate','worlds',
     'reconcile_source_candidate_red_green_receipt','candidate',
     null,'existing_systemia_operator_review'));
   }else{
    choices.push(action(3,'worlds:signed-draft-pr-review','worlds',
     'prepare_exact_source_bound_signed_draft_pr_approval','candidate',
     c.candidate_digest,'signed_systemia_gate_required'));
   }
  }else if(typeof c.state==='string'&&c.state.startsWith('hold_')){
   choices.push(action(2,'worlds:source-candidate-hold','worlds',
    'inspect_source_repair_anchor_drift','candidate',null,
    'existing_systemia_operator_review'));
  }
 }
 // AIW source metadata changed or failed its bounded official-source probe.
 // This is a Systemia human-review handoff, never permission to ingest data,
 // update the map, alter Caddy, or publish an infrastructure safety claim.
 if(companyReport.infrastructure_watch?.status==='verified_receipt'){
  const aiw=companyQueue.candidates?.filter(x=>
   x?.lane_key==='infrastructure-watch'&&
   /^aiw:[a-z0-9-]+:source-(?:change|unverified)$/.test(x.work_key||'')&&
   ['review_official_source_metadata_change','investigate_official_source_reachability'].includes(x.action)&&
   x.authority==='systemia_operator_review_required'&&
   x.execution_authorized===false&&x.publication_authorized===false)||[];
  if(aiw.length){
   const first=[...aiw].sort((a,b)=>a.work_key.localeCompare(b.work_key))[0];
   choices.push(action(2,first.work_key,'infrastructure-watch',
    'review_american_infrastructure_watch_official_source_evidence','company',
    'source:systemia/infrastructure-watch/source-registry.v1.json',
    'existing_systemia_operator_review'));
  }
 }
 // Friday atmospheric backlog is a real review obligation, not a publication grant.
 const atmosphere=companyReport.atmosphere_friday;
 if(atmosphere?.publication_authorized===false&&Array.isArray(atmosphere.editions)){
  const rows=(companyQueue.candidates||[]).filter(row=>{
   if(row?.lane_key!=='atmosphere-001'||row.authority!=='systemia_operator_review_required'||
      row.execution_authorized!==false||row.dispatch_authorized!==false||row.publication_authorized!==false||
      !/^\d{4}-\d{2}-\d{2}$/.test(row.edition||'')||row.work_key!=='atmosphere-001:friday-research:'+row.edition)return false;
   const e=atmosphere.editions.find(e=>e.edition===row.edition&&e.status===row.source_state);
   if(!e)return false;
   return row.action==='complete_friday_scientific_review_and_verify_journal_delivery'?
    e.status==='editorial_delivery_unverified'&&HASH.test(e.receipt_sha256||'')&&row.evidence_ref===e.receipt_sha256:
    row.action==='reconcile_friday_atmosphere_missing_or_held_edition'&&
    ['activation_required','discovery_missing','lease_held','retry_exhausted','invalid_existing_receipt','invalid_attempt_receipt','private_receipt_hold','retry_wait'].includes(e.status)&&row.evidence_ref==='source:github:issue:2705';
  });
  for(const row of rows.slice(0,4))choices.push(action(row.action.startsWith('reconcile')?2:3,row.work_key,'atmosphere-001',row.action,'company',row.evidence_ref,'systemia_operator_review_required'));
 }
 // Existing commercial demand receipt, not contact or bidding authority.
 const commercial=companyReport.commercial_demand;
 if(commercial?.state==='checkpoint_reconciled'&&commercial.send_authority===false&&commercial.payment_verified===false){
  const rows=(companyQueue.candidates||[]).filter(r=>
   r?.lane_key==='revenue'&&/^commercial-demand:[a-f0-9]{24}$/.test(r.work_key||'')&&
   ['verify_original_demand_and_prepare_scoped_offer','capture_original_notice_and_extract_scope'].includes(r.action)&&
   r.authority==='systemia_operator_review_required'&&r.execution_authorized===false&&
   r.outreach_authorized===false&&r.application_authorized===false&&r.payment_verified===false&&
   Date.parse(r.deadline)>+at&&r.original_deadline_verified===false&&
   ['source_explicit_offset','canadabuys_documented_csv_utc_minus_05'].includes(r.deadline_basis)&&
   Array.isArray(r.offer_keys)&&(r.action==='capture_original_notice_and_extract_scope'?r.offer_keys.length===0:r.offer_keys.length>0)&&
   (()=>{try{const u=new URL(r.evidence_ref);return u.protocol==='https:'&&!u.username&&!u.password&&!u.hash}catch{return false}})());
  for(const row of rows.slice(0,4)){
   choices.push(action(row.findmypart_priority===true?1:2,row.work_key,'revenue',
    row.action,'company',row.evidence_ref,'systemia_operator_review_required'));
  }
 }
 // Kaidance's existing revenue lane can nominate a sourced global notice.
 // This is research triage only. The final buyer/deadline/eligibility and
 // existing private Interaction Ledger / Passport permit stay separate.
 if(companyReport.global_opportunities?.status==='verified_source_receipt'){
  const global=companyQueue.candidates?.filter(x=>
   x?.lane_key==='revenue'&&
   /^global:worldbank:op[0-9]{6,10}$/.test(x.work_key||'')&&
   x.action==='verify_worldbank_notice_deadline_buyer_eligibility_and_delivery_fit'&&
   x.authority==='systemia_operator_review_required'&&
   x.execution_authorized===false&&x.outreach_authorized===false&&
   x.application_authorized===false&&x.payment_verified===false)||[];
  if(global.length){
   const first=[...global].sort((a,b)=>a.work_key.localeCompare(b.work_key))[0];
   choices.push(action(2,first.work_key,'revenue',
    'verify_global_contract_notice_and_independent_buyer_fit','company',
    'source:registry/kaidance-global-opportunity-sources.v1.json',
    'systemia_operator_review_required'));
  }
 }
 // Evercraft Network's existing source-bound Saban revival PR is reviewed by
 // the *same* company heartbeat. No auto-coding or network execution follows.
 if(companyReport.network_development?.status==='verified_receipt'){
  const rows=companyQueue.candidates?.filter(row=>
   row?.lane_key==='education-network'&&
   /^network:(ci_failed|ci_pending|field_gate_due|merged_needs_readback):[a-f0-9]{12}$/.test(row.work_key||'')&&
   ['investigate_failed_network_ci','reconcile_network_ci_run',
    'run_authorized_cross_device_encrypted_outage_test',
    'verify_owned_network_runtime_and_field_receipts'].includes(row.action)&&
   row.authority==='systemia_operator_review_required'&&
   row.source_authority==='github_rest_read_only'&&
   row.execution_authorized===false&&
   row.code_write_authorized===false&&row.production_mutation_authorized===false&&
   row.field_validated===false&&row.dispatch_authorized===false)||[];
  if(rows.length){
   const row=rows[0];
   choices.push(action(row.action==='investigate_failed_network_ci'?1:2,
    row.work_key,'education-network',row.action,'company',
    row.evidence_ref,'systemia_operator_review_required'));
  }
 }
 // A fresh source-bound World Radio CI review enters Systemia's existing
 // company decision, never an independent scheduler or source-writer. A green
 // PR only nominates the NEXT bounded Saban engineering task for admission.
 if(companyReport.world_radio_development?.status==='verified_receipt'){
  const phases=['ci_failed','ci_pending','ci_green_development_queued','merged_release_held'];
  const allowed=[
   'investigate_current_world_radio_ci_failure',
   'reconcile_current_world_radio_checks',
   'review_next_bounded_world_radio_engineering_increment',
   'verify_world_radio_owned_route_rights_and_physical_device'
  ];
  const rows=companyQueue.candidates?.filter(row=>
   row?.lane_key==='worlds'&&
   /^world-radio:(ci_failed|ci_pending|ci_green_development_queued|merged_release_held):[a-f0-9]{12}$/.test(row.work_key||'')&&
   phases.some((phase,i)=>row.work_key.startsWith('world-radio:'+phase+':')&&
    (row.action===allowed[i]||
     phase==='ci_green_development_queued'&&
     ['reconcile_current_world_radio_source_review',
      'review_radio_vote_patch_candidate_for_sandbox_proof'].includes(row.action)))&&
   row.mission_key==='evercraft-worlds-live-radio-development'&&
   row.goal_key==='world-radio-continuous-improvement'&&
   row.authority==='existing_systemia_saban_review_required'&&
   row.source_authority==='github_rest_read_only'&&
   row.dispatch_authorized===false&&row.execution_authorized===false&&
   row.code_write_authorized===false&&row.production_mutation_authorized===false&&
   row.release_authorized===false)||[];
  if(rows.length){
   const row=rows[0];
   choices.push(action(['investigate_current_world_radio_ci_failure',
    'reconcile_current_world_radio_source_review'].includes(row.action)?1:3,
    row.work_key,'worlds',row.action,'company',row.evidence_ref,
    'existing_systemia_saban_review_required'));
  }
 }
 // AirCore remains in the Systemia review queue until vendor P-Q curves and
 // physically measured evidence exist. Do not turn a code test into CADR.
 if(companyReport.aircore_development?.state==='source_reconciled'){
  const rows=companyQueue.candidates?.filter(row=>
   row?.lane_key==='aircore-development'&&
   row.mission_key==='breath-of-fresh-air-aircore-v01'&&
   ['restore_missing_aircore_owned_source','investigate_aircore_model_or_test_failure',
    'run_bounded_aircore_design_source_proof',
    'review_two_real_blower_and_filter_pressure_curves'].includes(row.action)&&
   row.authority==='systemia_operator_review_required'&&
   row.execution_authorized===false&&row.hardware_purchase_authorized===false&&
   row.partner_contact_authorized===false&&row.code_write_authorized===false&&
   row.physical_validation_verified===false)||[];
  if(rows.length){
   const row=rows[0];
   choices.push(action(row.action==='investigate_aircore_model_or_test_failure'?1:3,
    row.work_key,'aircore-development',row.action,'company',
    'source:registry/kaidance-aircore-development.v1.json',
    'systemia_operator_review_required'));
  }
 }
 // The session acquisition obligation is review-only and never replaces FindMyPart P0.
 const session=companyReport.aliev_session_continuity;
 if(session?.schema==='evercraft.kaidance.aliev-session-continuity.v1'&&
    session.observed_at===companyReport.observed_at&&
    session.live_source_refresh_verified===false&&session.source_ingest_authorized===false&&
    session.execution_authorized===false&&session.commercial_release_authorized===false){
  const task=companyQueue.candidates?.find(x=>x?.work_key==='aliev:session-freshness-reconcile'&&
   x.lane_key==='energy-infrastructure'&&x.priority===1&&
   x.action==='reconcile_owned_aliev_session_ingest_freshness_and_report_consumption'&&
   x.authority==='systemia_operator_review_required'&&x.execution_authorized===false&&
   x.source_ingest_authorized===false&&x.report_release_authorized===false);
  // Standing blocked-source work remains visible, but must not starve actionable receipts.
  // Review it ahead of generic unbound-product triage (4), after existing operational choices (0-3).
  if(task)choices.push(action(3.5,task.work_key,task.lane_key,task.action,'company',
   'source:systemia/organism/rivet-session-freshness.workflow.json','existing_systemia_operator_review'));
 }
 const eventCandidates=companyQueue.candidates?.filter(x=>
  x?.lane_key==='events'&&x.action==='verify_event_tender_source_buyer_eligibility_and_delivery_capacity'&&
  /^event:[a-f0-9]{20}$/.test(x.work_key||'')&&x.outreach_authorized===false&&
  x.dispatch_authorized===false&&x.authority==='founder_review_required'&&
  typeof x.evidence_ref==='string'&&(()=>{
   try{const u=new URL(x.evidence_ref);
    if(u.protocol!=='https:'||u.username||u.password||u.hash)return false;
    if(u.hostname==='www.find-tender.service.gov.uk')return true;
    if(u.hostname==='oregonbuys.gov')
     return u.pathname==='/bso/external/bidDetail.sda'&&
      u.searchParams.size===3&&
      /^S-[A-Z0-9]{3,12}-\d{8}$/.test(u.searchParams.get('docId')||'')&&
      u.searchParams.get('external')==='true'&&
      u.searchParams.get('parentUrl')==='close';
    if(['sam.gov','www.sam.gov','beta.sam.gov'].includes(u.hostname))
     return /^\/opp\/[a-f0-9]{32}\/view\/?$/i.test(u.pathname)&&!u.search;
    return false;
   }catch{return false}
  })())||[];
 for(const candidate of eventCandidates.slice(0,4)){
  choices.push(action(3,candidate.work_key,'events',
   'check_original_event_tender_and_eligibility_before_founder_approved_pitch',
   'company',candidate.evidence_ref,'founder_review_required'));
 }
 const unbound=companyQueue.candidates?.filter(x=>
  x?.action==='bind_existing_systemia_capability_or_admit_bounded_new_adapter'&&
  /^product:[a-z0-9-]+:adapter-admission$/.test(x.work_key||'')&&
  x.authority==='source_review_required')||[];
 if(unbound.length){
  const first=[...unbound].sort((a,b)=>a.work_key.localeCompare(b.work_key))[0];
  choices.push(action(4,first.work_key,'systemia-core',
   'review_unbound_product_lane_and_existing_capability','company',
   'source:registry/public-products.json','source_review_required'));
 }
 choices.sort((a,b)=>a.priority-b.priority||a.work_key.localeCompare(b.work_key));
 const selected=choices[0]||null;
 const stableDecision=hash({action:selected?.work_key||'none',
  action_key:selected?.action_key||'none',evidence:selected?.evidence_ref||null,
  authority:selected?.authority||'none'});
 const changed=previous?.schema==='evercraft.kaidance.next-action-state.v1'&&
   previous.decision_ref===stableDecision?0:1;
 const held=selected?.priority===0?1:0;
 const report={schema:'evercraft.kaidance.next-action.v1',
  observed_at:at.toISOString(),
  status:selected?held?'requires_reconciliation':'handoff_candidate':'no_verified_next_action',
  current_next_action:selected,
  candidate_count:choices.length,candidates:choices.slice(0,10),
  source_status:sourceStatus,decision_ref:stableDecision,
  execution_performed:false,adapter_dispatched:false,
  checkout_mutations:0,publication_actions:0,customer_contacts:0,
  code_changes:0,provider_receipt_independently_refetched:false,
  source_trust:'existing_local_receipts_not_independent_provider_attestation'};
 const state={schema:'evercraft.kaidance.next-action-state.v1',
  decision_ref:stableDecision,observed_at:report.observed_at};
 const snapshot={schema:'evercraft.kaidance.mission-snapshot.v1',
  snapshot_ref:hash({decision_ref:stableDecision,changed,held}),
  observed_at:report.observed_at,
  counts:{scanned:1+Object.keys(SOURCE).length,changed:Math.max(changed,held),admitted:0,held},
  evidence_refs:[stableDecision,selected?.evidence_ref].filter(Boolean)};
 return {report,state,snapshot};
}
function atomicJson(file,value){
 const dir=path.dirname(file);
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 if(fs.lstatSync(dir).isSymbolicLink()||
    fs.existsSync(file)&&fs.lstatSync(file).isSymbolicLink())
  throw Error('kaidance_next_action_private_path_symlink');
 const temp=file+'.'+process.pid+'.'+randomBytes(6).toString('hex')+'.tmp';
 try{fs.writeFileSync(temp,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
 fs.renameSync(temp,file)}
 finally{if(fs.existsSync(temp))fs.unlinkSync(temp)}
}
export function writeKaidanceNextAction({
 outDir,companyReport,companyQueue,now=new Date(),approvedAccountId=process.env.EVERCRAFT_APPROVED_STRIPE_ACCOUNT_ID||''
}={}){
 if(!outDir||!path.isAbsolute(outDir))throw Error('kaidance_next_action_absolute_output_required');
 const dir=path.resolve(outDir),parent=path.dirname(dir),sources={};
 // Only the canonical sibling layout is a valid source root. A random
 // temporary output path must not inspect unrelated adjacent private files.
 const expectedLayout=path.basename(dir)==='kaidance-company-heartbeat';
 for(const [name,entry] of Object.entries(SOURCE)){
  sources[name]=expectedLayout?readSource(parent,entry,now):
   {status:STATUS.missing,reason:'canonical_sibling_layout_not_configured'};
 }
 // The same beat can project a bounded, private radar intake batch. The batch
 // is a local observation, not independent provider attestation. It cannot
 // refresh its own source verification timestamps or authorize execution.
 if(expectedLayout){
  const input=readSource(parent,{file:'contribution-engine/qualified-input.json',
   schema:'evercraft.contribution.qualified-input.v1',max_age_ms:2*3600000},now);
  if(input.status==='fresh'){
   try{
    const {receipt_hash,...body}=input.data;
    if(!HASH.test(receipt_hash||'')||hash(body)!==receipt_hash||
       body.execution_authorized!==false||!Array.isArray(body.rows)||body.rows.length>200||
       Date.parse(body.observed_at)>+new Date(now)||
       !body.rows.every(row=>row&&Number.isFinite(Date.parse(row.checkedAt))&&Date.parse(row.checkedAt)<=Date.parse(body.observed_at)))
     throw Error('contribution_input_invalid');
    sources.contribution={status:'fresh',data:projectContributionQueue(body.rows,{now:+new Date(now)})};
   }catch{sources.contribution={status:'invalid',reason:'contribution_input_invalid'};}
  }else if(input.status!=='missing'){
   sources.contribution={status:input.status,reason:input.reason};
  }
 }
 const stateFile=path.join(dir,'next-action-state.json');
 let previous=null;
 if(fs.existsSync(stateFile)){
  const stat=fs.lstatSync(stateFile);
  if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o077)!==0)
   throw Error('kaidance_next_action_state_untrusted');
  previous=JSON.parse(fs.readFileSync(stateFile,'utf8'));
  if(previous.schema!=='evercraft.kaidance.next-action-state.v1')
   throw Error('kaidance_next_action_state_schema_invalid');
 }
 const {report,state,snapshot}=planKaidanceNextAction({
  now,companyReport,companyQueue,sources,previous,approvedAccountId});
 atomicJson(path.join(dir,'next-action.json'),report);
 atomicJson(path.join(dir,'next-action-mission-snapshot.json'),snapshot);
 atomicJson(stateFile,state);
 return {report,snapshot};
}
