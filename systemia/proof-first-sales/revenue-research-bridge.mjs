// Bridge Kaidance's existing source research queue to the existing owned
// public-demand durable goal executor. No parallel scheduler or sender.
import {createHash} from 'node:crypto';
import {projectRevenuePulse} from './kaidance-revenue-pulse.mjs';
const hash=v=>createHash('sha256').update(v).digest('hex');
const safeRow=r=>r?.lane_key==='revenue'&&/^commercial-demand:[a-f0-9]{24}$/.test(r.work_key||'')&&
 ['capture_original_notice_and_extract_scope','verify_original_demand_and_prepare_scoped_offer'].includes(r.action)&&
 r.execution_authorized===false&&r.outreach_authorized===false&&r.application_authorized===false&&r.payment_verified===false&&
 r.original_deadline_verified===false&&r.authority==='systemia_operator_review_required';
const lanes={'media':'commercial-media','commercial-media':'commercial-media','software':'software','research':'research','parts-research':'research','ev-planning':'ev-planning'};
export async function advanceRevenueResearch({checkpoint,portfolio,painIndex,directory,plan,run,browse,now=new Date(),limit=3}={}){
 if(!Number.isFinite(+now)||!Number.isInteger(limit)||limit<1||limit>3||typeof plan!=='function'||typeof run!=='function'||typeof browse!=='function')throw Error('invalid_research_bridge');
 const flags={outreach_sent:false,application_submitted:false,payment_verified:false};
 const summary={schema:'evercraft.systemia.revenue-research-bridge.v1',observed_at:now.toISOString(),attempted:0,captured:0,reused:0,held:0,browser_calls:0,...flags};
 let pulse;try{pulse=projectRevenuePulse({checkpoint,portfolio,painIndex,now});}catch{return {...summary,state:'source_held'};}
 if(pulse?.summary?.state!=='checkpoint_reconciled'||pulse.summary.source_observed_at!==checkpoint?.last_cycle_at||
    checkpoint?.schema!=='evercraft.kaidance.discovery-checkpoint.v1'||!Array.isArray(checkpoint.records)||
    checkpoint.records.length>20000||!Array.isArray(pulse.candidates)||pulse.candidates.length>12||
    !Number.isFinite(Date.parse(checkpoint.last_cycle_at))||+now-Date.parse(checkpoint.last_cycle_at)>3600000||+now<Date.parse(checkpoint.last_cycle_at))return {...summary,state:'source_held'};
 const byKey=new Map(checkpoint.records.map(c=>['commercial-demand:'+hash(c.candidate_ref).slice(0,24),c]));
 if(byKey.size!==checkpoint.records.length)throw Error('duplicate_source_identity');
 const day=checkpoint.last_cycle_at.slice(0,10);
 const rows=[],seen=new Set();
 for(const row of pulse.candidates){
  if(summary.browser_calls>=limit)break;
  const hold=reason=>{summary.held++;rows.push({work_key:row?.work_key||null,state:reason});};
  const c=byKey.get(row.work_key);
  if(!safeRow(row)||seen.has(row.work_key)||!c||c.source_url!==row.evidence_ref||c.last_seen_at!==checkpoint.last_cycle_at||
     c.stage!=='research_required'||c.qualified!==false||c.contact_authorized!==false||!Number.isFinite(Date.parse(row.deadline))||Date.parse(row.deadline)<=+now){hold('source_binding_held');continue;}
  seen.add(row.work_key);
  let u;try{u=new URL(c.source_url);}catch{hold('invalid_url');continue;}
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.port){hold('url_requires_review');continue;}
  const lane=Object.hasOwn(lanes,c.suggested_lane)?lanes[c.suggested_lane]:null;
  if(!lane||typeof c.title!=='string'||!c.title.trim()){hold('source_scope_held');continue;}
  // Observation slot is local metadata, not represented as buyer-provided text.
  // The existing goal store deduplicates same URL/title/lane within this UTC day.
  const job=plan({hits:[{url:u.href,title:c.title.slice(0,265)+' [observation '+day+']',lane}],now}).jobs?.[0];
  if(!job){hold('research_plan_held');continue;}
  try{
   const result=await run({directory,job,now:new Date(),browse:async request=>{
    if(summary.browser_calls>=limit||request?.url!==u.href||!Array.isArray(request.actions)||request.actions.length!==0)throw Error('bounded_read_only_browser_required');
    summary.browser_calls++;return await browse(request);
   }});
   if(result.dispatched===true)summary.attempted++;
   if(result.local_receipt_verified!==true||result.goal_state!=='complete'||result.source_url!==u.href||
      result.qualified!==false||result.contact_authorized!==false||result.execution_authorized!==false||result.send_performed!==false){hold('capture_receipt_held');continue;}
   if(result.dispatched===false)summary.reused++;
   if(result.capture_state!=='captured_requires_research'){hold('original_source_capture_held');continue;}
   summary.captured++;
   rows.push({work_key:row.work_key,state:'captured_requires_scope_review',goal_key:result.goal_key,artifact:result.artifact,source_url:u.href,deadline:row.deadline});
  }catch{hold('durable_goal_held')}
 }
 return {...summary,state:'reconciled',rows};
}
