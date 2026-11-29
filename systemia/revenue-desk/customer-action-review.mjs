// Local review projection over existing owned Gmail receipts. Never a sender,
// CRM mutation, buyer qualification, or autonomous commercial commitment.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {classifyBuyerText} from './buyer-message-classification.mjs';
import {pathToFileURL} from 'node:url';
import {privateOutput} from './owned-draft-review-runner.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,256}$/.test(x);
const fresh=(x,now,ms)=>Number.isFinite(Date.parse(x))&&Date.parse(x)<=+now&&+now-Date.parse(x)<=ms;
const safe=x=>x?.contact_authorized===false&&x.qualified===false&&x.payment_verified===false;
export function projectCustomerActions(packets,{now=new Date()}={}){
 if(!Array.isArray(packets)||packets.length>100||!Number.isFinite(+now))throw Error('invalid_customer_packets');
 const rows=new Map(),conflicts=new Set(),suppressed=new Set();let rejected=0,replays=0;const excluded=new Set();
 for(const p of packets){
  if(p?.schema!=='evercraft.systemia.owned-reply-review.v1'||!fresh(p.observed_at,now,24*3600000)||p.review_only!==true||p.external_effects_authorized!==false||p.send_authority!==false||p.provider_write_performed!==false||!Array.isArray(p.rows)||p.rows.length>30){rejected++;continue;}
  for(const x of p.rows){
   if(!safe(x)||!id(x.message_id)||!id(x.thread_id)||x.evidence_ref!=='gmail-message:'+x.message_id||typeof x.recipient!=='string'||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x.recipient)||!fresh(x.observed_at,now,14*86400000)||typeof x.excerpt!=='string'||x.excerpt.length>4000||hash(x.excerpt)!==x.excerpt_sha256||!Array.isArray(x.hypotheses)||x.hypotheses.length>3||!['suppression_review','current_request_review','relationship_review'].includes(x.state)){rejected++;continue;}
   const recipient=x.recipient.toLowerCase();
   const old=rows.get(x.message_id);
   if(old){
    if(old.thread_id!==x.thread_id||old.recipient!==recipient||old.excerpt_sha256!==x.excerpt_sha256||old.state!==x.state)conflicts.add(x.message_id);
    else replays++;
    continue;
   }
   rows.set(x.message_id,{...x,recipient});
   const classification=classifyBuyerText({text:x.excerpt,sender:recipient});
   if(['employment_or_job_notification','bulk_or_list_notification'].includes(classification)){excluded.add(x.message_id);continue;}
   if(x.state==='current_request_review'&&classification!=='buyer_request_clue'){excluded.add(x.message_id);continue;}
   if(x.state==='suppression_review')suppressed.add(recipient);
  }
 }
 const latest=new Map();
 for(const x of rows.values()){
  const old=latest.get(x.thread_id);
  if(!old||Date.parse(x.observed_at)>Date.parse(old.observed_at))latest.set(x.thread_id,x);
  else if(x.message_id!==old.message_id&&x.observed_at===old.observed_at){conflicts.add(x.message_id);conflicts.add(old.message_id);}
 }
 const actions=[];
 for(const x of latest.values()){
  if(conflicts.has(x.message_id)||excluded.has(x.message_id))continue;
  const hold=suppressed.has(x.recipient);
  if(x.state==='relationship_review'&&!hold)continue;
  const state=hold?'suppression_review':x.hypotheses.length?'verify_scope_and_prepare_offer':'interpret_unmatched_current_request';
  actions.push({state,source_ref:x.evidence_ref,thread_id:x.thread_id,message_id:x.message_id,recipient:x.recipient,observed_at:x.observed_at,excerpt:x.excerpt,excerpt_sha256:x.excerpt_sha256,offer_keys:hold?[]:x.hypotheses.filter(h=>h?.evidence_ref===x.evidence_ref&&typeof h.key==='string'&&h.match_score>=100).map(h=>h.key),required_review:['original_thread_current_status','identity_and_interaction_ledger','suppression_and_existing_commitments','buyer_need_and_delivery_capacity','exact_response_approval'],qualified:false,contact_authorized:false,payment_verified:false});
 }
 // Recompute scope state from validated hypothesis references.
 for(const x of actions)if(x.state==='verify_scope_and_prepare_offer'&&!x.offer_keys.length)x.state='interpret_unmatched_current_request';
 const rank=x=>x.state==='suppression_review'?0:x.offer_keys.some(k=>k.startsWith('findmypart-'))?1:x.state==='verify_scope_and_prepare_offer'?2:3;
 actions.sort((a,b)=>rank(a)-rank(b)||Date.parse(b.observed_at)-Date.parse(a.observed_at));
 const counts={packets:packets.length,unique_messages:rows.size,nonbuyer_messages_excluded:excluded.size,replays,conflicts:conflicts.size,rejected,suppression_reviews:actions.filter(x=>x.state==='suppression_review').length,scope_reviews:actions.filter(x=>x.state==='verify_scope_and_prepare_offer').length,unmatched_requests:actions.filter(x=>x.state==='interpret_unmatched_current_request').length};
 return {schema:'evercraft.systemia.customer-action-review.v1',observed_at:now.toISOString(),counts,actions,review_only:true,send_authority:false,external_effects_authorized:false,payment_verified:false};
}
function readPrivate(file){
 if(!path.isAbsolute(file)||fs.realpathSync(file)!==file)throw Error('unsafe_customer_receipt');
 const dir=fs.lstatSync(path.dirname(file));
 if(!dir.isDirectory()||dir.uid!==process.getuid()||(dir.mode&0o077))throw Error('unsafe_customer_receipt');
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{const s=fs.fstatSync(fd);if(!s.isFile()||s.uid!==process.getuid()||(s.mode&0o077)||s.size>2000000||s.nlink!==1)throw Error('unsafe_customer_receipt');return JSON.parse(fs.readFileSync(fd,'utf8'));}finally{fs.closeSync(fd);}
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 try{
  const [out,...files]=process.argv.slice(2);
  if(!out||!files.length)throw Error('customer_action_usage');
  const save=privateOutput(out);
  const result=projectCustomerActions(files.map(readPrivate));save(result);
  console.log(JSON.stringify({schema:result.schema,counts:result.counts,private_review_saved:true,send_authority:false,payment_verified:false,production_modified:false}));
 }catch{console.error('CUSTOMER_ACTION_REVIEW_HELD');process.exitCode=1;}
}
