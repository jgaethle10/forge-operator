// Existing Revenue Desk -> existing Proof-First Sales portfolio lookup.
// Fixed loopback GET only. No CRM writes, new contacts, prices or permissions.
import http from 'node:http';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {buildScopedPortfolio} from '../saban/revenue-swarm.mjs';
import {lookupReportedProblem} from './demand-portfolio-review.mjs';
import {privateOutput} from '../revenue-desk/owned-draft-review-runner.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const pick=(r,keys)=>keys.map(k=>r?.[k]).find(v=>typeof v==='string'&&v.trim())?.trim()??'';
const closed=new Set(['won','lost','closed','disqualified','declined','cancelled']);
const contacted=new Set(['sent','contacted','outreach_sent','followed_up','replied','responded','negotiating','objection']);
function entries(x,depth=0){
 if(Array.isArray(x))return x;
 if(depth>2||!x||typeof x!=='object')throw Error('desk_schema_hold');
 for(const k of ['opportunities','records','items','results','leads'])if(Array.isArray(x[k]))return x[k];
 if(x.data)return entries(x.data,depth+1);
 throw Error('desk_schema_hold');
}
function localDay(now){
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;
}
function dueDate(x,today){
 const s=x.slice(0,10);
 return /^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s&&s<=today;
}
export function reviewDeskSnapshot(payload,{portfolio,painIndex,now=new Date(),source='existing_revenue_desk_loopback'}={}){
 if(!Number.isFinite(+now))throw Error('desk_clock_hold');
 const data=entries(payload);
 if(data.length>1000)throw Error('desk_row_limit');
 const today=localDay(now),idCounts=new Map(),prepared=[];let invalid=0;
 for(const row of data){
  if(!row||typeof row!=='object'||Array.isArray(row)){invalid++;continue;}
  const rawId=['id','opportunity_id','lead_id','record_id','uuid'].map(k=>row[k]).find(x=>typeof x==='string'||Number.isSafeInteger(x));
  const id=String(rawId??'').trim();
  if(!/^[A-Za-z0-9_.:-]{1,160}$/.test(id)){invalid++;continue;}
  idCounts.set(id,(idCounts.get(id)??0)+1);
  const status=pick(row,['status','stage','state']).toLowerCase().replace(/[\s-]+/g,'_');
  const pain=pick(row,['pain','pain_point','problem','problem_statement','known_problem','buyer_need','stated_need','need']);
  const original=pick(row,['sourceText','source_text','signal_text','signal','original_message','buyer_message']);
  const ref=pick(row,['source_url','source_ref','source_message_id','thread_id','email_thread_id','source']);
  const reply=pick(row,['reply','buyer_reply','response_text']);
  const follow=pick(row,['followup','next_follow_up','next_followup','follow_up_at']);
  const priorSent=Array.isArray(row.sent)?row.sent.some(x=>x!==null&&x!==''&&!(typeof x==='object'&&Object.keys(x).length===0)):!!row.sent;
  const contactReported=priorSent||contacted.has(status)||!!pick(row,['sent_at','last_sent_at','outreach_message_id','provider_message_id']);
  const suppressed=row.opted_out===true||row.do_not_contact===true||row.contact_suppressed===true||['do_not_contact','opted_out','suppressed'].includes(status);
  const promise=row.unfulfilled_commitment===true||row.delivery_pending===true||status==='fulfillment_pending';
  const due=dueDate(follow,today);
  const named=!!pick(row,['buyer','buyer_name','contact_name','decision_maker','contact_person']);
  const contactPresent=!!pick(row,['contact','contact_email','email']);
  const sourceRef='revenue-desk:opportunity:'+id;
  const text=reply||original||pain;
  const hypotheses=!suppressed&&!closed.has(status)&&!promise?lookupReportedProblem(text,{portfolio,painIndex,evidenceRef:sourceRef}).filter(x=>x.match_score>=100):[];
  const keys=hypotheses.map(x=>x.key);
  let action=suppressed?'suppression_review':promise?'prior_commitment_review':closed.has(status)?'closed_review':reply?'original_reply_review':contactReported?'reconcile_prior_outreach':keys.length?'verify_original_problem_and_scope':'resolve_original_problem';
  prepared.push({source_id:id,source_ref:sourceRef,action,source_claims:{named_buyer:named,contact_present:contactPresent,original_text_present:!!original,original_ref_present:!!ref,reply_reported:!!reply,prior_outreach_reported:contactReported,followup_due_unverified:due},
   reported_problem_sha256:text?sha(text):null,scope_lookup_keys:keys,findmypart_priority:keys.some(k=>k.startsWith('findmypart-')),original_evidence_verified:false,buyer_qualified:false,contact_authorized:false,payment_verified:false});
 }
 const conflicts=[...idCounts.values()].filter(n=>n>1).reduce((n,x)=>n+x,0);
 const rows=prepared.filter(x=>idCounts.get(x.source_id)===1);
 const rank=x=>({suppression_review:0,prior_commitment_review:1,original_reply_review:2,closed_review:8})[x.action]??(x.findmypart_priority?3:x.source_claims.followup_due_unverified?4:x.action==='reconcile_prior_outreach'?5:x.scope_lookup_keys.length?6:7);
 rows.sort((a,b)=>rank(a)-rank(b)||a.source_id.localeCompare(b.source_id));
 const counts={source_rows:data.length,invalid,duplicate_rows_held:conflicts,review_rows:rows.length,scope_lookup_matches:rows.filter(x=>x.scope_lookup_keys.length).length,findmypart_matches:rows.filter(x=>x.findmypart_priority).length,actions:{}};
 for(const x of rows)counts.actions[x.action]=(counts.actions[x.action]??0)+1;
 return {schema:'evercraft.systemia.owned-desk-scope-review.v1',observed_at:now.toISOString(),source,counts,rows,review_only:true,source_claims_unverified:true,coverage_complete:false,send_authority:false,payment_verified:false,production_modified:false};
}
export function readDesk(){
 return new Promise((resolve,reject)=>{
  const req=http.get('http://127.0.0.1:8795/api/opportunities',{agent:false,headers:{Accept:'application/json'}},res=>{
   if(res.statusCode!==200){res.destroy();reject(Error('desk_http_'+String(res.statusCode)));return;}
   let n=0;const chunks=[];
   res.on('data',b=>{n+=b.length;if(n>8*1024*1024){req.destroy(Error('desk_size_hold'));return;}chunks.push(b);});
   res.on('error',reject);
   res.on('end',()=>{try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))}catch{reject(Error('desk_json_hold'))}});
  });
  const timer=setTimeout(()=>req.destroy(Error('desk_timeout_hold')),8000);req.on('close',()=>clearTimeout(timer));req.on('error',reject);
 });
}
async function main(){
 const [out,mode]=process.argv.slice(2);
 if(![3,4].includes(process.argv.length)||(mode!==undefined&&mode!=='--local-db'))throw Error('desk_review_usage');
 const save=privateOutput(out);
 const read=p=>JSON.parse(fs.readFileSync(new URL('../../'+p,import.meta.url),'utf8'));
 let portfolio,painIndex;
 try{portfolio=buildScopedPortfolio({catalog:read('public/.well-known/evercraft-machine-catalog.json'),registry:read('registry/catalog.json')});painIndex=read('public/.well-known/evercraft-pain-index.json');}
 catch{throw Error('desk_portfolio_hold');}
 let payload;
 if(mode==='--local-db'){
  try{payload=JSON.parse(execFileSync('python3',[fileURLToPath(new URL('./owned-desk-sqlite-read.py',import.meta.url))],{encoding:'utf8',timeout:15000,maxBuffer:8*1024*1024,stdio:['ignore','pipe','pipe']}));}
  catch(e){const code=String(e.stderr??'').trim();throw Error(/^desk_db_[a-z_]+$/.test(code)?code:'desk_db_reader_hold');}
 }else payload=await readDesk();
 const review=reviewDeskSnapshot(payload,{portfolio,painIndex,source:mode==='--local-db'?'existing_revenue_desk_sqlite_read_only':'existing_revenue_desk_loopback'});
 save(review);
 console.log(JSON.stringify({schema:review.schema,source:review.source,counts:review.counts,private_review_saved:true,source_claims_unverified:true,send_authority:false,payment_verified:false,production_modified:false}));
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)main().catch(e=>{const m=String(e?.message??''),c=String(e?.code??'');const reason=/^desk_(?:[a-z_]+|http_\d{3})$/.test(m)?m:m==='gmail_review_output_path_hold'?'desk_private_output_hold':c==='ECONNREFUSED'?'desk_loopback_not_listening':c==='ECONNRESET'?'desk_loopback_reset':'desk_unclassified_local_hold';console.error(JSON.stringify({state:'held',reason,send_authority:false,payment_verified:false,production_modified:false}));process.exitCode=1});
