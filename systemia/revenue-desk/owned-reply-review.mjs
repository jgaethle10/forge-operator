// Owner-only read-only triage of recent replies to existing commercial conversations.
// No mailbox changes, outreach authorization, qualification or full-history claims.
import {createHash} from 'node:crypto';
import {classifyBuyerText} from './buyer-message-classification.mjs';
import {deriveDemandScopeHypotheses} from '../proof-first-sales/demand-portfolio-review.mjs';
const BASE='https://gmail.googleapis.com/gmail/v1/users/me';
const id=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,256}$/.test(x);
const addr=x=>typeof x==='string'&&/^[a-z0-9.!#$%&'*+/=?^_{}|~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(x.trim())?x.trim().toLowerCase():null;
const mailbox=x=>{const s=String(x??'').trim(),m=/^[^<>,\r\n]*<([^<>]+)>$/.exec(s);return addr(m?m[1]:s);};
const sha=x=>createHash('sha256').update(x).digest('hex');
const labels=m=>Array.isArray(m?.labelIds)?m.labelIds:[];
const ignored=m=>labels(m).some(x=>['DRAFT','SPAM','TRASH'].includes(x));
const header=(m,n)=>{const h=m?.payload?.headers?.filter(x=>String(x.name).toLowerCase()===n.toLowerCase())??[];if(h.length>1)throw Error('duplicate_header');return h[0]?.value??'';};
const auto=m=>{const a=header(m,'Auto-Submitted');return (a&&a.toLowerCase()!=='no')||header(m,'X-Autoreply')||header(m,'X-Autorespond')||header(m,'X-Failed-Recipients')||/^(mailer-daemon|postmaster|no-?reply)@/i.test(mailbox(header(m,'From'))||'');};
const hold=/\b(?:unsubscribe|remove me|remove us|stop (?:emailing|contacting)|do not contact|don't contact|not interested|no thank you|no thanks|not at this time|not right now|already hired|already found|not moving forward|no budget|next spring|in the spring|spring 2027)\b/i;
function plain(p){
 if(p?.mimeType==='text/plain'&&typeof p.body?.data==='string'&&!p.body.attachmentId&&p.body.data.length<=40000)return Buffer.from(p.body.data,'base64url').toString('utf8');
 if(['multipart/alternative','multipart/mixed'].includes(p?.mimeType)){
  const parts=(p.parts??[]).filter(x=>x.mimeType==='text/plain'&&!x.filename);
  if(parts.length===1)return plain(parts[0]);
 }
 return null;
}
export function currentReply(body){
 if(typeof body!=='string'||body.length>20000)return '';
 const lines=[];
 for(const l of body.split(/\r?\n/)){
  if(/^\s*(?:>|On .+wrote:|From:|Sent:|_{5,}|-{2,}\s*(?:Original Message|Forwarded message)|--\s*$)/i.test(l))break;
  lines.push(l);
 }
 return lines.join('\n').trim().slice(0,4000);
}
export function selectReply(thread,owner,now=new Date(),{allowNew=false}={}){
 if(!id(thread?.id)||!addr(owner)||!Array.isArray(thread.messages)||thread.messages.length>100||!thread.messages.length)return null;
 const seen=new Set();
 for(const m of thread.messages){if(!id(m?.id)||m.threadId!==thread.id||seen.has(m.id)||!Array.isArray(m.labelIds)||!Number.isFinite(Number(m.internalDate))||Number(m.internalDate)<=0||Number(m.internalDate)>+now)return null;seen.add(m.id);}
 const active=thread.messages.filter(m=>!ignored(m)).sort((a,b)=>Number(b.internalDate)-Number(a.internalDate));
 const latest=active[0];if(!latest||labels(latest).includes('SENT')||auto(latest)||+now-Number(latest.internalDate)>14*86400000)return null;
 if(active[1]&&Number(active[1].internalDate)===Number(latest.internalDate))return null;
 const sent=active.find(m=>labels(m).includes('SENT'));if(!sent&&!allowNew)return null;
 const sender=mailbox(header(latest,'From'));
 if(!sender||sender===owner||mailbox(header(latest,'To'))!==owner||(sent&&(mailbox(header(sent,'From'))!==owner||mailbox(header(sent,'To'))!==sender))||['Cc','Bcc'].some(n=>header(latest,n)||(sent&&header(sent,n))))return null;
 return {thread_id:thread.id,message_id:latest.id,outbound_id:sent?.id??null,recipient:sender,observed_at:new Date(Number(latest.internalDate)).toISOString()};
}
export async function scoutOwnedReplies({accessToken,owner,portfolio,painIndex,now=new Date(),fetchImpl=fetch,clock=Date.now,onPrivateReview,lane='replies',continuation=null,targets=null}={}){
 if(typeof accessToken!=='string'||accessToken.length<16||!addr(owner)||!Number.isFinite(+now)||typeof onPrivateReview!=='function')throw Error('gmail_reply_input_hold');
 owner=addr(owner);
 if(!['replies','inbound','desk_history'].includes(lane))throw Error('gmail_reply_lane_hold');
 const targeted=lane==='desk_history';
 if(targeted&&(!Array.isArray(targets)||targets.length<1||targets.length>20||targets.some(x=>typeof x!=='string'||x.length>254||! /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,63}$/.test(x)||x!==addr(x)||x===owner)||new Set(targets).size!==targets.length))throw Error('gmail_reply_targets_hold');
 if(!targeted&&targets!==null)throw Error('gmail_reply_targets_hold');
 const exactTargets=new Set(targeted?targets:[]);
 const history=new Map([...exactTargets].map(x=>[x,{recipient:x,outbound_messages_seen:0,current_reply_candidates:0}]));
 const historySeen=new Set();
 // Freeze the search window for resumable pagination. A cursor is private,
 // short-lived, and never treated as complete mailbox or contact history.
 const anchor=continuation?.anchor??now.toISOString();
 const at=Date.parse(anchor);
 if(!Number.isFinite(at)||at>+now||+now-at>24*3600000)throw Error('gmail_reply_cursor_expired');
 const q=targeted?'in:sent before:'+Math.floor(at/1000)+' {'+[...exactTargets].sort().map(x=>'to:'+x).join(' ')+'}':(lane==='replies'?'in:sent':'in:inbox -category:promotions -category:social')+' after:'+Math.floor((at-30*86400000)/1000)+' before:'+Math.floor(at/1000)+' {subject:quote subject:proposal subject:estimate subject:invoice subject:project subject:website subject:commercial subject:parts subject:pilot subject:service subject:request subject:offer}';
 const queryDigest=sha(q);
 if(continuation&&(continuation.lane!==lane||continuation.query_sha256!==queryDigest||typeof continuation.page_token!=='string'||!continuation.page_token||continuation.page_token.length>4096))throw Error('gmail_reply_cursor_hold');
 const end=clock()+120000;
 let requests=0;
 async function get(p,query={}){
  if(clock()>=end||requests>=65)throw Error('gmail_reply_budget_hold');
  const url=new URL(BASE+p);url.search=new URLSearchParams(query);
  requests++;
  const res=await fetchImpl(url,{method:'GET',headers:{Authorization:'Bearer '+accessToken,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(Math.max(1,Math.min(10000,end-clock())))});
  if(!res.ok)throw Error('gmail_reply_http_'+res.status);
  const rd=res.body.getReader(),chunks=[];let n=0;
  try{for(;;){const {done,value}=await rd.read();if(done)break;n+=value.byteLength;if(n>2000000)throw Error('gmail_reply_size_hold');chunks.push(Buffer.from(value));}}finally{await rd.cancel();}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
 }
 const list=await get('/threads',{q,maxResults:'30',...(continuation?{pageToken:continuation.page_token}:{})});
 if(list.threads!==undefined&&!Array.isArray(list.threads))throw Error('gmail_reply_list_hold');
 const threads=list.threads??[];
 if(threads.length>30||threads.some(t=>!id(t.id))||new Set(threads.map(t=>t.id)).size!==threads.length)throw Error('gmail_reply_list_hold');
 const rows=[],counts={listed:threads.length,thread_metadata_read:0,latest_reply_candidates:0,body_read:0,explicit_asks:0,scope_matches:0,suppression_clues:0,nonbuyer_notifications:0,read_holds:0};
 for(const t of threads){
  try{
   const meta=await get('/threads/'+t.id,{format:'metadata'});
   if(meta.id!==t.id)throw Error('thread_identity');
   counts.thread_metadata_read++;
   if(targeted){
    if(!Array.isArray(meta.messages)||meta.messages.length>100)throw Error('thread_metadata_hold');
    for(const x of meta.messages){
     if(!id(x?.id)||x.threadId!==t.id||!Array.isArray(x.labelIds)||!Number.isFinite(Number(x.internalDate))||Number(x.internalDate)<=0||Number(x.internalDate)>+now)throw Error('thread_metadata_hold');
     if(ignored(x)||!labels(x).includes('SENT')||mailbox(header(x,'From'))!==owner||header(x,'Cc')||header(x,'Bcc'))continue;
     const target=mailbox(header(x,'To'));
     if(exactTargets.has(target)&&!historySeen.has(x.id)){historySeen.add(x.id);history.get(target).outbound_messages_seen++;}
    }
   }
   const selected=selectReply(meta,owner,now,{allowNew:lane==='inbound'});if(!selected||(lane==='inbound'&&selected.outbound_id)||(targeted&&!exactTargets.has(selected.recipient)))continue;
   if(targeted)history.get(selected.recipient).current_reply_candidates++;
   counts.latest_reply_candidates++;
   const m=await get('/messages/'+selected.message_id,{format:'full'});
   const metadata=meta.messages.find(x=>x.id===selected.message_id);
   if(m.id!==selected.message_id||m.threadId!==selected.thread_id||String(m.internalDate)!==String(metadata.internalDate)||ignored(m)||labels(m).includes('SENT')||auto(m)||mailbox(header(m,'From'))!==selected.recipient||mailbox(header(m,'To'))!==owner||header(m,'Cc')||header(m,'Bcc'))throw Error('message_identity');
   const raw=plain(m.payload),excerpt=currentReply(raw);
   counts.body_read++;
   const ref='gmail-message:'+selected.message_id;
   const classification=classifyBuyerText({text:excerpt,sender:selected.recipient,listId:header(m,'List-Id'),precedence:header(m,'Precedence')});
   if(['employment_or_job_notification','bulk_or_list_notification'].includes(classification)){counts.nonbuyer_notifications++;continue;}
   const blocked=hold.test(excerpt),explicit=!blocked&&classification==='buyer_request_clue'&&excerpt.length>=12;
   if(blocked)counts.suppression_clues++;
   if(explicit)counts.explicit_asks++;
   if(lane==='inbound'&&!explicit&&!blocked)continue;
   const hypotheses=explicit?deriveDemandScopeHypotheses({source_kind:lane==='inbound'?'client_request':'client_reply',observed_at:selected.observed_at,evidence_refs:[ref],demand_evidence_ref:ref,demand_text:excerpt},{portfolio,painIndex,now}).filter(h=>h.match_score>=100):[];
   if(hypotheses.length)counts.scope_matches++;
   rows.push({...selected,evidence_ref:ref,body_sha256:typeof raw==='string'?sha(raw):null,excerpt,excerpt_sha256:sha(excerpt),hypotheses,state:blocked?'suppression_review':explicit?'current_request_review':'relationship_review',contact_authorized:false,qualified:false,payment_verified:false});
  }catch{counts.read_holds++;if(clock()>=end||requests>=65)break;}
 }
 const rank=x=>x.state==='suppression_review'?0:x.hypotheses.some(h=>h.key.startsWith('findmypart-'))?1:x.hypotheses.length?2:x.state==='current_request_review'?3:4;
 rows.sort((a,b)=>rank(a)-rank(b)||Date.parse(b.observed_at)-Date.parse(a.observed_at));
 const next=list.nextPageToken??null;
 if(next!==null&&(typeof next!=='string'||!next||next.length>4096||next===continuation?.page_token))throw Error('gmail_reply_cursor_hold');
 // On a failed or partially read page retry the same page rather than skipping evidence.
 const cursor=counts.read_holds?null:next?{lane,anchor,query_sha256:queryDigest,page_token:next}:null;
 const historyCounts=targeted?{targets:history.size,targets_with_prior_outbound:[...history.values()].filter(x=>x.outbound_messages_seen>0).length,exact_outbound_messages:historySeen.size,targets_with_current_reply:[...history.values()].filter(x=>x.current_reply_candidates>0).length}:null;
 const flags={review_only:true,external_effects_authorized:false,send_authority:false,provider_write_performed:false,full_history_confirmed:false,payment_verified:false};
 await onPrivateReview({schema:'evercraft.systemia.owned-reply-review.v1',observed_at:now.toISOString(),lane,rows,...(targeted?{target_history:[...history.values()]}:{}),continuation:cursor,page_retry_required:counts.read_holds>0,...flags});
 return {schema:'evercraft.systemia.owned-reply-review-summary.v1',observed_at:now.toISOString(),lane,counts,...(targeted?{history_counts:historyCounts}:{}),requests,pagination_remaining:!!next,continuation_saved:!!cursor,page_retry_required:counts.read_holds>0,coverage_complete:false,private_review_saved:true,...flags};
}
