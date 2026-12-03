// Saban's commercial research allocation advice. Existing receipt producers only.
// No network, capacity leases, scheduler, new source polling, sender or payment.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {privateOutput} from '../revenue-desk/owned-draft-review-runner.mjs';
const schemas={freelance:'evercraft.systemia.freelance-demand-review.v1',external:'evercraft.systemia.external-buyer-review.v1',customer:'evercraft.systemia.owned-reply-review.v1',short_cycle:'evercraft.systemia.short-cycle-demand-review.v1'};
const integer=(x,max=10000)=>Number.isSafeInteger(x)&&x>=0&&x<=max;
const fresh=(x,now)=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&Date.parse(x)<=+now&&+now-Date.parse(x)<=24*3600000;
const base=(x,kind,now)=>x?.schema===schemas[kind]&&fresh(x.observed_at,now)&&x.review_only===true&&x.payment_verified===false&&Array.isArray(x.rows)&&x.rows.length<=100;
function observe(kind,x,now){
 if(!x)return {state:'unobserved',sample:null,request_clues:null,scope_matches:null,observed_at:null};
 const bad={state:'stale_or_invalid',sample:null,request_clues:null,scope_matches:null,observed_at:null};
 if(!base(x,kind,now))return bad;
 let sample,clues,matches,truncated;
 if(kind==='freelance'){
  const c=x.counts;
  if(x.contact_authorized!==false||x.send_authority!==false||x.coverage_complete!==false||
    !['observed','partial_source_review'].includes(x.state)||!c||!integer(c.comments_read,40)||!integer(c.comments_listed,5000)||!integer(c.read_holds,42)||
    c.comments_read>c.comments_listed||!integer(c.buyer_request_clues,40)||c.buyer_request_clues!==x.rows.length||!integer(c.scope_matches,40)||
    c.scope_matches!==x.rows.filter(r=>Array.isArray(r.offer_keys)&&r.offer_keys.length).length||
    c.buyer_request_clues>c.comments_read||x.rows.some(r=>r.contact_authorized!==false||r.buyer_qualified!==false||r.payment_verified!==false)||
    typeof x.comment_sample_truncated!=='boolean')return bad;
  sample=c.comments_read;clues=c.buyer_request_clues;matches=c.scope_matches;truncated=x.comment_sample_truncated||c.read_holds>0;
 }else if(kind==='external'){
  const c=x.counts;
  if(x.contact_authorized!==false||x.execution_authorized!==false||x.send_performed!==false||x.coverage_complete!==false||!['seed','discover'].includes(x.mode)||!c||
    !integer(c.reviewed,3)||c.reviewed!==x.rows.length||!integer(c.scope_matches,3)||
    c.scope_matches!==x.rows.filter(r=>r.state==='scope_review_required'&&Array.isArray(r.hypotheses)&&r.hypotheses.length).length||
    x.rows.some(r=>r.contact_authorized!==false||r.execution_authorized!==false||r.payment_verified!==false))return bad;
  const active=x.rows.filter(r=>r.state==='scope_review_required'&&Array.isArray(r.hypotheses)&&r.hypotheses.length&&typeof r.deadline==='string'&&Date.parse(r.deadline)>+now);
  sample=c.reviewed;clues=x.rows.filter(r=>['scope_review_required','unmatched_source_review_required'].includes(r.state)).length;matches=active.length;truncated=true;
 }else if(kind==='short_cycle'){
  const c=x.counts,o=x.original_source_checks;
  if(x.external_effects_authorized!==false||x.coverage_complete!==false||!c||!o||
    !Array.isArray(x.sources)||x.sources.length!==4||!x.sources.some(s=>s.state==='observed')||
    !integer(c.index_pointers,80)||!integer(c.distinct_research_signals,20)||!integer(c.matched,20)||
    !['attempted','verified','closed_or_ineligible','held'].every(k=>integer(o[k],20))||!integer(o.unprocessed,80)||
    o.attempted!==o.verified+o.closed_or_ineligible+o.held||c.index_pointers!==o.attempted+o.unprocessed||
    o.verified!==x.rows.length||c.distinct_research_signals!==x.rows.length||
    new Set(x.rows.map(r=>r.prospect_key)).size!==x.rows.length||
    c.matched!==x.rows.filter(r=>Array.isArray(r.hypotheses)&&r.hypotheses.length).length||
    x.rows.some(r=>!/^hn:\d{1,20}$/.test(r.prospect_key||'')||r.source_ref!=='https://news.ycombinator.com/item?id='+r.prospect_key.slice(3)||
      r.original_source_verified!==true||r.contact_authorized!==false||r.paid_order_confirmed!==false||
      !Array.isArray(r.hypotheses)||r.hypotheses.length>3||
      !Number.isFinite(Date.parse(r.source_observed_at))||Date.parse(r.source_observed_at)>Date.parse(x.observed_at)||
      Date.parse(x.observed_at)-Date.parse(r.source_observed_at)>7*86400000))return bad;
  const current=x.rows.filter(r=>+now-Date.parse(r.source_observed_at)<=7*86400000);
  sample=o.attempted;clues=current.length;matches=current.filter(r=>r.hypotheses.length>0).length;truncated=true;
 }else{
  if(x.lane!=='desk_history'||x.external_effects_authorized!==false||x.send_authority!==false||x.provider_write_performed!==false||x.full_history_confirmed!==false||
    !Array.isArray(x.target_history)||x.target_history.length>20||!Array.isArray(x.desk_target_map)||x.desk_target_map.length>1000||
    x.target_history.some(r=>!integer(r.outbound_messages_seen)||!integer(r.current_reply_candidates))||
    new Set(x.target_history.map(r=>r.recipient)).size!==x.target_history.length||
    x.rows.some(r=>r.contact_authorized!==false||r.qualified!==false||r.payment_verified!==false))return bad;
  sample=x.target_history.length;clues=x.rows.filter(r=>r.state==='current_request_review').length;
  matches=x.rows.filter(r=>r.state==='current_request_review'&&Array.isArray(r.hypotheses)&&r.hypotheses.some(h=>h.match_score>=100)).length;truncated=true;
 }
 return {state:'bounded_observation',sample,request_clues:clues,scope_matches:matches,observed_at:x.observed_at,sample_incomplete:truncated};
}
export function planCommercialAcquisition({receipts={},now=new Date()}={}){
 if(!Number.isFinite(+now))throw Error('commercial_clock_hold');
 const f=observe('freelance',receipts.freelance,now),e=observe('external',receipts.external,now),c=observe('customer',receipts.customer,now),s=observe('short_cycle',receipts.short_cycle,now);
 const lanes=[
  {key:'findmypart_direct',priority:0,state:'protected_founder_p0',next_action:'review_existing_parts_intake_and_source_new_explicit_parts_requests',sample:null,request_clues:null,scope_matches:null,slot_recommended:true,collector_execution_verified:false},
  {key:'first_party_requests',...e,priority:e.scope_matches>0?1:4,next_action:e.scope_matches>0?'review_existing_source_scope_eligibility_and_capacity':'explore_new_first_party_request_source',slot_recommended:e.scope_matches>0,collector_execution_verified:false},
  {key:'existing_customer',...c,priority:c.request_clues>0?1:5,next_action:c.request_clues>0?'review_current_customer_request':'wait_for_new_correspondence_or_independently_review_history',slot_recommended:c.request_clues>0,collector_execution_verified:false},
  {key:'short_cycle_requests',...s,priority:s.scope_matches>0?1:6,next_action:s.scope_matches>0?'review_current_original_buyer_request_scope_and_response_channel':'refresh_bounded_short_cycle_source_when_due',slot_recommended:s.scope_matches>0,collector_execution_verified:false},
  {key:'fresh_operational_demand',priority:3,state:'exploration_required',next_action:'identify_new_source_with_explicit_paid_operational_problem',sample:null,request_clues:null,scope_matches:null,slot_recommended:false,collector_execution_verified:false},
  {key:'freelance_board',...f,priority:f.scope_matches>0?2:6,next_action:f.state==='bounded_observation'&&f.request_clues===0&&f.sample>=20?'defer_repeat_sample_until_new_evidence':f.scope_matches>0?'review_original_matched_request':'review_channel_only_if_new_signal',slot_recommended:false,collector_execution_verified:false}
 ];
 // Review slots, not compute or spend. First reserve P0; active customer work
 // precedes new source exploration. No conversion/profit rates without evidence.
 const customer=lanes.find(x=>x.key==='existing_customer'),external=lanes.find(x=>x.key==='first_party_requests'),explore=lanes.find(x=>x.key==='fresh_operational_demand'),freelance=lanes.find(x=>x.key==='freelance_board'),short=lanes.find(x=>x.key==='short_cycle_requests');
 const chosen=[lanes[0],...(customer.slot_recommended?[customer]:[]),...(short.slot_recommended?[short]:[]),...(external.slot_recommended?[external]:[]),...(freelance.scope_matches>0?[freelance]:[]),explore].slice(0,3);
 for(const x of lanes)x.slot_recommended=chosen.includes(x);
 const recommendations=chosen.map((x,i)=>({slot:i+1,lane:x.key,action:x.next_action,authority:'review_only',execution_authorized:false}));
 return {schema:'evercraft.saban.commercial-acquisition-review.v1',observed_at:now.toISOString(),state:'advisory_only',lanes:lanes.sort((a,b)=>a.priority-b.priority||a.key.localeCompare(b.key)),recommendations,
  verified_qualified_buyers:null,verified_accepted_offers:null,attributed_settled_revenue_cents:null,attributed_profit_cents:null,compute_consumption:null,allocation_basis:'bounded_source_clues_not_conversion_or_profit',findmypart_p0_preserved:true,review_slots:3,external_spend_authorized:false,capacity_lease_authorized:false,execution_authorized:false,send_authority:false,payment_verified:false};
}
export function readCommercialReceipt(file){
 if(typeof file!=='string'||!path.isAbsolute(file)||path.normalize(file)!==file||fs.realpathSync(file)!==file)throw Error('commercial_receipt_path_hold');
 const dir=fs.lstatSync(path.dirname(file));
 if(!dir.isDirectory()||dir.uid!==process.getuid()||(dir.mode&0o077))throw Error('commercial_receipt_path_hold');
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{const st=fs.fstatSync(fd);if(!st.isFile()||st.uid!==process.getuid()||st.nlink!==1||(st.mode&0o077)||st.size>2000000)throw Error('commercial_receipt_file_hold');return JSON.parse(fs.readFileSync(fd,'utf8'));}finally{fs.closeSync(fd);}
}
export function runCommercialAcquisition({enabled=false,paths={},now=new Date()}={}){
 if(!enabled)return {schema:'evercraft.saban.commercial-acquisition-review.v1',state:'not_admitted',execution_authorized:false};
 const receipts={},held=[];
 for(const k of Object.keys(schemas))if(paths[k]){
  try{receipts[k]=readCommercialReceipt(paths[k]);}catch{held.push(k);}
 }
 return {...planCommercialAcquisition({receipts,now}),input_read_holds:held};
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 try{
  const [out,freelance,external,customer,short_cycle]=process.argv.slice(2);
  if(![6,7].includes(process.argv.length))throw Error('commercial_review_usage');
  const save=privateOutput(out);
  const report=runCommercialAcquisition({enabled:true,paths:{freelance,external,customer,short_cycle}});
  save(report);console.log(JSON.stringify(report,null,2));
 }catch{console.error('COMMERCIAL_ACQUISITION_REVIEW_HELD');process.exitCode=1;}
}
