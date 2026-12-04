#!/usr/bin/env node
// Client001: private, aggregate-only source-to-paid-service evidence.
// No customer identifiers, third-party analytics, payments, client logins,
// or auto-issued revenue claims. Never store this ledger in the source tree.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';

export const sources=Object.freeze([
 'web','fb-post','fb-reel','ig-reel','qr','partner','other','all'
]);
export const stages=Object.freeze([
 'distribution','inquiry','booked','paid_first_visit','business_total'
]);
const evidenceTypes=['evercraft_activity','owner_aggregate','evercraft_inbox_evidence'];
const signals={
 distribution:['owned_campaign'],
 inquiry:['coded_email_observed','owner_reported_campaign'],
 booked:['owner_reported_campaign','coded_email_and_owner'],
 paid_first_visit:['owner_reported_campaign','coded_email_and_owner'],
 business_total:['owner_business_aggregate']
};
const fields=new Set(['id','period','source','stage','count','revenue_cents',
 'evidence','source_signal','evidence_ref','recorded_at','first_time_only']);
const idPattern=/^C001-[A-Z0-9][A-Z0-9_-]{3,55}$/;
const periodPattern=/^20\d{2}-(?:0[1-9]|1[0-2])$/;
const datePattern=/^20\d{2}-\d{2}-\d{2}$/;
const safeRefPattern=/^[a-z0-9][a-z0-9_-]{3,95}$/i;

export function validateEvent(e){
 if(!e||typeof e!=='object'||Array.isArray(e))throw Error('event_not_object');
 for(const k of Object.keys(e))if(!fields.has(k))throw Error('unknown_or_private_field:'+k);
 for(const k of fields)if(!Object.hasOwn(e,k))throw Error('missing_field:'+k);
 if(!idPattern.test(e.id))throw Error('invalid_event_id');
 if(!periodPattern.test(e.period))throw Error('invalid_period');
 if(!sources.includes(e.source)||!stages.includes(e.stage))
  throw Error('invalid_source_or_stage');
 if(!datePattern.test(e.recorded_at)||Number.isNaN(Date.parse(e.recorded_at+'T00:00:00Z')))
  throw Error('invalid_recorded_at');
 if(!safeRefPattern.test(e.evidence_ref))throw Error('invalid_evidence_reference');
 if(!evidenceTypes.includes(e.evidence))throw Error('invalid_evidence');
 if(!signals[e.stage].includes(e.source_signal))throw Error('invalid_source_signal');
 if(!Number.isSafeInteger(e.count)||e.count<0||e.count>10000)
  throw Error('invalid_aggregate_count');
 if(e.stage!=='business_total'&&e.count<1)throw Error('empty_stage_count');
 if(e.revenue_cents!==null&&(!Number.isSafeInteger(e.revenue_cents)||
  e.revenue_cents<0||e.revenue_cents>100000000))
  throw Error('invalid_aggregate_revenue');
 if(typeof e.first_time_only!=='boolean')throw Error('first_time_only_must_be_boolean');
 if(e.stage==='distribution'){
  if(e.evidence!=='evercraft_activity'||e.revenue_cents!==null||
    e.first_time_only||e.source==='all')throw Error('distribution_requires_owned_activity_only');
 }else if(e.stage==='inquiry'){
  if(!['owner_aggregate','evercraft_inbox_evidence'].includes(e.evidence)||
    e.revenue_cents!==null||e.first_time_only||e.source==='all')
   throw Error('inquiry_requires_actual_evidence');
 }else if(e.stage==='booked'){
  if(e.evidence!=='owner_aggregate'||e.revenue_cents!==null||
    e.first_time_only||e.source==='all')throw Error('booking_requires_owner_report');
 }else if(e.stage==='paid_first_visit'){
  if(e.evidence!=='owner_aggregate'||!e.first_time_only||
    e.source==='all')throw Error('paid_requires_owner_first_visit_confirmation');
 }else if(e.stage==='business_total'){
  if(e.source!=='all'||e.evidence!=='owner_aggregate'||
    e.revenue_cents===null||e.first_time_only)
   throw Error('business_total_requires_owner_aggregate_amount');
 }
 // Even valid events are *source-associated*. No auto conversion of
 // impressions/inquiries/appointments into paid revenue or causal uplift.
 return Object.freeze({...e});
}

export function parseLedger(raw){
 if(raw.length>2_000_000)throw Error('aggregate_ledger_too_large');
 const events=[],ids=new Set(),references=new Set();
 for(const line of raw.split(/\r?\n/)){
  if(!line.trim())continue;
  if(line.length>2048)throw Error('aggregate_event_too_large');
  let value;try{value=JSON.parse(line)}catch{throw Error('invalid_jsonl')}
  const e=validateEvent(value);
  if(ids.has(e.id))throw Error('duplicate_event_id');
  ids.add(e.id);
  const referenceKey=[e.period,e.stage,e.source,e.evidence_ref].join('/');
  if(references.has(referenceKey))throw Error('duplicate_outcome_evidence');
  references.add(referenceKey);
  events.push(e);
 }
 return events;
}

export function summarize(events){
 const valid=parseLedger(events.map(v=>JSON.stringify(v)).join('\n'));
 const latest=valid.length?
  valid.map(x=>x.period).sort().at(-1):null;
 const paid=valid.filter(x=>x.stage==='paid_first_visit');
 const paidCount=paid.length?paid.reduce((s,x)=>s+x.count,0):null;
 const known=paid.filter(x=>x.revenue_cents!==null);
 const knownCents=known.length?known.reduce((s,x)=>s+x.revenue_cents,0):null;
 const allAmountsKnown=paid.length>0&&known.length===paid.length;
 const total=valid.filter(x=>x.stage==='business_total');
 const periods=Object.fromEntries(total.map(x=>[x.period,x.revenue_cents]));
 const months=Object.keys(periods).sort();
 let comparison=null;
 if(months.length>1){
  const curr=months.at(-1),prior=months.at(-2);
  const [y,m]=prior.split('-').map(Number);
  const next=y+(m===12?1:0)+'-'+String(m===12?1:m+1).padStart(2,'0');
  if(next===curr)comparison={prior_period:prior,current_period:curr,
   observed_change_cents:periods[curr]-periods[prior],
   causal_evercraft_uplift_proven:false};
 }
 const bySource={};
 for(const src of sources.filter(s=>s!=='all')){
  const relevant=valid.filter(x=>x.source===src);
  if(!relevant.length)continue;
  const countFor=stage=>{
   const rows=relevant.filter(x=>x.stage===stage);
   return rows.length?rows.reduce((sum,x)=>sum+x.count,0):null;
  };
  const srcPaid=relevant.filter(x=>x.stage==='paid_first_visit');
  bySource[src]={
   distribution_actions:countFor('distribution'),
   observed_inquiries:countFor('inquiry'),
   reported_bookings:countFor('booked'),
   owner_confirmed_first_paid_visits:countFor('paid_first_visit'),
   confirmed_paid_revenue_cents:srcPaid.length&&srcPaid.every(x=>x.revenue_cents!==null)?
    srcPaid.reduce((sum,x)=>sum+x.revenue_cents,0):null
  };
 }
 return {
  schema:'evercraft.client001.source-to-paid-evidence-report.v1',
  latest_period:latest,event_count:valid.length,
  distribution_actions:valid.filter(e=>e.stage==='distribution').reduce((s,e)=>s+e.count,0),
  owner_confirmed_first_paid_visits:paidCount,
  confirmed_paid_revenue_cents:allAmountsKnown?knownCents:null,
  documented_partial_paid_revenue_cents:allAmountsKnown?null:knownCents,
  unpaid_or_unconfirmed_inquiries_never_counted:true,
  source_association_is_not_causal_incrementality:true,
  independently_verified_incremental_revenue_cents:null,
  business_total_comparison:comparison,
  compensation_terms_agreed:false,
  invoice_authorized:false,
  customer_identifiers_collected:false,
  by_source:bySource
 };
}

export function defaultLedgerPath(){
 return path.join(os.homedir(),'.local/share/evercraft/storage/commercial',
  'client001','aggregate-evidence.jsonl');
}
function rejectSourceCheckout(file){
 const real=path.resolve(file);
 const thisRepo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
 if(real===thisRepo||real.startsWith(thisRepo+path.sep))
  throw Error('ledger_must_live_outside_git_checkout');
}
function readLedger(file){
 rejectSourceCheckout(file);
 try{
  if(fs.lstatSync(file).isSymbolicLink())throw Error('ledger_symlink_refused');
  return parseLedger(fs.readFileSync(file,'utf8'));
 }catch(e){if(e.code==='ENOENT')return [];throw e}
}
export function recordEvent(file,event){
 rejectSourceCheckout(file);
 const checked=validateEvent(event);
 const existing=readLedger(file);
 parseLedger([...existing,checked].map(x=>JSON.stringify(x)).join('\n'));
 const dir=path.dirname(path.resolve(file));
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 if(fs.lstatSync(dir).isSymbolicLink())throw Error('ledger_parent_symlink_refused');
 const fd=fs.openSync(file,fs.constants.O_WRONLY|fs.constants.O_CREAT|
  fs.constants.O_APPEND|fs.constants.O_NOFOLLOW,0o600);
 try{
  const st=fs.fstatSync(fd);
  if(!st.isFile()||(st.mode&0o077)!==0)throw Error('ledger_permissions_unsafe');
  fs.writeSync(fd,JSON.stringify(checked)+'\n');
  fs.fsyncSync(fd);
 }finally{fs.closeSync(fd)}
 return {state:'AGGREGATE_EVIDENCE_RECORDED',id:checked.id,
  stage:checked.stage,customer_identifiers_collected:false,
  revenue_claim_issued:false};
}

function argsToMap(args){
 const out={};
 for(let i=0;i<args.length;i+=2){
  if(!['--file','--event'].includes(args[i])||!args[i+1]||out[args[i]])
   throw Error('unsupported_or_incomplete_argument');
  out[args[i]]=args[i+1];
 }
 return out;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const mode=process.argv[2];
  if(!['report','record'].includes(mode))throw Error('usage_report_or_record');
  const a=argsToMap(process.argv.slice(3));
  const file=a['--file']||defaultLedgerPath();
  if(mode==='report'){
   if(a['--event'])throw Error('report_disallows_event');
   process.stdout.write(JSON.stringify(summarize(readLedger(file)),null,2)+'\n');
  }else{
   if(!a['--event'])throw Error('record_requires_event_json_file');
   if(fs.lstatSync(a['--event']).isSymbolicLink())throw Error('event_file_symlink_refused');
   const event=JSON.parse(fs.readFileSync(a['--event'],'utf8'));
   process.stdout.write(JSON.stringify(recordEvent(file,event),null,2)+'\n');
  }
 }catch(e){
  process.stderr.write('CLIENT001_LEDGER_HOLD='+String(e.message).slice(0,120)+'\n');
  process.exitCode=1;
 }
}
