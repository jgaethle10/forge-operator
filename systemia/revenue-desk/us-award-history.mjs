#!/usr/bin/env node
// Read-only USAspending award, transaction-obligation and reported-subaward
// intake. Invoked only by the existing Kaidance company heartbeat.
// No new scheduler, CRM, outreach, bids, spend or production mutation.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';

const SCHEMA='evercraft.kaidance.us-funding-history.v1';
const STATE_SCHEMA='evercraft.kaidance.us-funding-history-state.v1';
const API='https://api.usaspending.gov/api/v2';
const SOURCE='https://api.usaspending.gov/';
const REFRESH_MS=6*60*60*1000;
const STALE_MS=24*60*60*1000;
const MAX_BYTES=2500000;
const MAX_STATE_BYTES=32000000;
const PAGE_LIMIT=100;
const MAX_AWARD_PAGES=3;
const MAX_DETAIL_AWARDS=8;
const DETAIL_LIMIT=5000;
const MAX_HISTORY=5000;
const PNW_LOCATIONS=[
 {country:'USA',state:'WA'},
 {country:'USA',state:'OR'},
 {country:'USA',state:'ID'},
 {country:'USA',state:'MT'},
 {country:'USA',state:'AK'}
];
const STATE_BY_FIPS={'53':'WA','41':'OR','16':'ID','30':'MT','02':'AK','2':'AK'};
const AWARD_TYPES=['A','B','C','D','02','03','04','05'];
const AWARD_FIELDS=[
 'Award ID','Recipient Name','Recipient UEI','Awarding Agency','Awarding Sub Agency',
 'Funding Agency','Funding Sub Agency','Description','Award Type','Contract Award Type',
 'Award Amount','Total Outlays','Base Obligation Date','Last Modified Date',
 'Start Date','End Date','Place of Performance State Code','Primary Place of Performance',
 'generated_internal_id'
];
const HASH=value=>'sha256:'+createHash('sha256').update(JSON.stringify(value)).digest('hex');
const text=(value,max=500)=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max):'';
const number=value=>{
 if(value===null||value===undefined||value==='')return null;
 const n=Number(value);
 return Number.isFinite(n)?n:null;
};
const isoDate=value=>{
 const s=text(value,40);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return null;
 const ms=Date.parse(s+'T00:00:00Z');
 return Number.isFinite(ms)?new Date(ms).toISOString().slice(0,10):null;
};
function fail(code){throw Error(code)}
function ensurePrivateDir(dir){
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const st=fs.lstatSync(dir);
 if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o077)!==0)fail('us_funding_private_directory_invalid');
}
function readPrivateJson(file){
 if(!fs.existsSync(file))return null;
 const st=fs.lstatSync(file);
 if(!st.isFile()||st.isSymbolicLink()||(st.mode&0o077)!==0||st.size>MAX_STATE_BYTES)
  fail('us_funding_private_state_invalid');
 return JSON.parse(fs.readFileSync(file,'utf8'));
}
function writePrivateJson(dir,name,value){
 ensurePrivateDir(dir);
 const file=path.join(dir,name);
 if(fs.existsSync(file)&&fs.lstatSync(file).isSymbolicLink())fail('us_funding_output_symlink');
 const tmp=file+'.'+process.pid+'.'+randomBytes(5).toString('hex')+'.tmp';
 try{
  fs.writeFileSync(tmp,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
  fs.renameSync(tmp,file);
 }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
}
function stateCode(value){
 const raw=text(String(value??''),8).toUpperCase();
 if(['WA','OR','ID','MT','AK'].includes(raw))return raw;
 return STATE_BY_FIPS[raw]||null;
}
function safePageMetadata(value){
 return value&&typeof value==='object'&&Number.isInteger(value.page)&&
  typeof value.hasNext==='boolean';
}
export function normalizeUsAwardRecord(raw,{observedAt}={}){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
 const awardId=text(raw['Award ID'],120);
 const internalId=text(raw.generated_internal_id,240);
 const recipient=text(raw['Recipient Name'],220);
 const state=stateCode(raw['Place of Performance State Code']);
 if(!awardId||!recipient||!state)return null;
 return {
  work_key:'us-funding:'+createHash('sha256').update('usaspending-award:'+awardId).digest('hex').slice(0,24),
  source:'usaspending_v2_award_search',
  award_id:awardId,
  generated_internal_id:internalId||null,
  award_type:text(raw['Award Type'],100)||null,
  contract_award_type:text(raw['Contract Award Type'],120)||null,
  recipient_name:recipient,
  recipient_uei:text(raw['Recipient UEI'],32)||null,
  awarding_agency:text(raw['Awarding Agency'],180)||null,
  awarding_subagency:text(raw['Awarding Sub Agency'],180)||null,
  funding_agency:text(raw['Funding Agency'],180)||null,
  funding_subagency:text(raw['Funding Sub Agency'],180)||null,
  description:text(raw.Description,900)||null,
  place_of_performance_state:state,
  place_of_performance_state_verified:state!==null,
  award_amount_usd:number(raw['Award Amount']),
  total_outlays_usd:number(raw['Total Outlays']),
  cumulative_transaction_obligation_usd:null,
  obligation_transaction_count:null,
  obligation_coverage:'not_yet_retrieved',
  reported_subaward_amount_usd:null,
  reported_subaward_count:null,
  subaward_coverage:'not_yet_retrieved',
  base_obligation_date:isoDate(raw['Base Obligation Date']),
  last_modified_date:isoDate(raw['Last Modified Date']),
  period_start:isoDate(raw['Start Date']),
  period_end:isoDate(raw['End Date']),
  observed_at:observedAt,
  source_url:internalId?
   API+'/awards/'+encodeURIComponent(internalId)+'/':
   SOURCE,
  named_buyer_verified:false,
  current_purchasing_need_verified:false,
  available_subcontract_budget_usd:null,
  evercraft_revenue_usd:null,
  outreach_authorized:false,
  bid_or_application_authorized:false,
  payment_authorized:false
 };
}
export function normalizeUsTransaction(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
 const id=text(raw.id,240),date=isoDate(raw.action_date);
 if(!id||!date)return null;
 return {
  transaction_id:id,
  action_date:date,
  action_type:text(raw.action_type,40)||null,
  action_type_description:text(raw.action_type_description,160)||null,
  modification_number:text(raw.modification_number,80)||null,
  description:text(raw.description,900)||null,
  award_type_code:text(raw.type,20)||null,
  federal_action_obligation_usd:number(raw.federal_action_obligation),
  face_value_loan_guarantee_usd:number(raw.face_value_loan_guarantee),
  original_loan_subsidy_cost_usd:number(raw.original_loan_subsidy_cost),
  assistance_listing:text(raw.cfda_number,40)||null
 };
}
export function normalizeUsSubaward(raw,{primeAwardId,primeRecipientName,observedAt}={}){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
 const id=text(String(raw.id??''),80);
 const numberValue=text(raw.subaward_number,160);
 const recipient=text(raw.recipient_name,220);
 const date=isoDate(raw.action_date);
 if(!id||!recipient||!date)return null;
 return {
  subaward_record_id:id,
  subaward_number:numberValue||null,
  prime_award_id:primeAwardId,
  prime_recipient_name:primeRecipientName,
  subrecipient_name:recipient,
  subaward_description:text(raw.description,900)||null,
  subaward_date:date,
  reported_subaward_amount_usd:number(raw.amount),
  observed_at:observedAt,
  source_url:API+'/subawards/',
  available_subcontract_budget_usd:null,
  collected_evercraft_revenue_usd:null
 };
}
async function postJson(fetcher,endpoint,body,timeoutMs=6500){
 const response=await fetcher(API+endpoint,{
  method:'POST',redirect:'error',
  headers:{accept:'application/json','content-type':'application/json',
   'user-agent':'Evercraft-Systemia-US-Funding-Research/1.0'},
  body:JSON.stringify(body),signal:AbortSignal.timeout(timeoutMs)
 });
 if(!response.ok)fail('us_funding_http_'+response.status);
 const length=Number(response.headers?.get?.('content-length')||0);
 if(length>MAX_BYTES)fail('us_funding_response_oversized');
 const raw=await response.text();
 if(Buffer.byteLength(raw,'utf8')>MAX_BYTES)fail('us_funding_response_oversized');
 return JSON.parse(raw);
}
function candidateFromAward(award){
 const desc=(award.description||'').toLowerCase();
 const fit=/(gis|geospatial|mapping|engineering|research|data|software|technology|resilien|disaster|emergency|infrastructure|environment|monitoring|hazard|recovery|water|wastewater|climate)/.test(desc);
 return {
  ...award,
  commercial_fit_signal:fit?'capability_keyword_match':'unclassified',
  systemia_next_action:'verify_prime_recipient_current_need_buyer_and_purchasing_route',
  evidence_class:'official_federal_award_record',
  named_decision_maker:null,
  procurement_route:'requires_recipient_or_prime_verification',
  outreach_authorized:false,
  execution_authorized:false
 };
}
function buildReceipt({now,status,lastSourceCheckedAt,awards=[],subawards=[],transactions=[],coverage={},newCounts={},sourceError=null,sourceRequestPerformed=true}){
 const candidates=awards.slice(0,60).map(candidateFromAward);
 const report={
  schema:SCHEMA,observed_at:now.toISOString(),status,
  source_key:'usaspending-v2-awards-transactions-subawards',
  official_source_url:SOURCE,
  last_source_checked_at:lastSourceCheckedAt||null,
  source_request_performed:sourceRequestPerformed,
  source_scope:'Public USAspending award and transaction data for WA, OR, ID, MT and AK place of performance; award types A-D and 02-05; reported subawards for up to eight selected prime awards. This is not SAM.gov notice coverage, state/local procurement coverage, complete grant program coverage, or a complete subcontract market.',
  awards_observed:awards.length,
  transactions_observed:transactions.length,
  reported_subawards_observed:subawards.length,
  new_awards:newCounts.awards||0,
  new_transactions:newCounts.transactions||0,
  new_subawards:newCounts.subawards||0,
  coverage,
  review_candidates:candidates,
  authority:{
   source_metadata_only:true,systemia_review_required:true,
   named_buyer_verified:false,current_need_verified:false,
   available_subcontract_budget_verified:false,
   outreach_authorized:false,bid_or_application_authorized:false,
   payment_authorized:false,production_mutations:0
  },
  source_error:sourceError,
  receipt_hash:null
 };
 report.receipt_hash=HASH({...report,receipt_hash:null});
 return report;
}
export function classifyUsFundingReceipt(value,now=new Date()){
 const empty={status:'not_connected',review_candidates:[],sources_observed:0,newly_seen:0};
 if(!value)return empty;
 const at=now instanceof Date?now:new Date(now);
 const age=+at-Date.parse(value.observed_at||'');
 if(!Number.isFinite(age)||age< -60000||age>15*60*1000)return {...empty,status:'stale'};
 const valid=value.schema===SCHEMA&&
  ['fetched','cooldown','stale','held_source_error'].includes(value.status)&&
  value.source_key==='usaspending-v2-awards-transactions-subawards'&&
  value.authority?.source_metadata_only===true&&
  value.authority?.systemia_review_required===true&&
  value.authority?.named_buyer_verified===false&&
  value.authority?.current_need_verified===false&&
  value.authority?.available_subcontract_budget_verified===false&&
  value.authority?.outreach_authorized===false&&
  value.authority?.bid_or_application_authorized===false&&
  value.authority?.payment_authorized===false&&
  value.authority?.production_mutations===0&&
  Array.isArray(value.review_candidates)&&value.review_candidates.length<=60&&
  typeof value.receipt_hash==='string'&&
  value.receipt_hash===HASH({...value,receipt_hash:null})&&
  value.review_candidates.every(row=>
   /^us-funding:[a-f0-9]{24}$/.test(row.work_key||'')&&
   typeof row.award_id==='string'&&row.award_id.length>0&&
   typeof row.recipient_name==='string'&&
   ['WA','OR','ID','MT','AK'].includes(row.place_of_performance_state)&&
   row.outreach_authorized===false&&row.execution_authorized===false&&
   row.available_subcontract_budget_usd===null&&row.evercraft_revenue_usd===null);
 if(!valid)return {...empty,status:'invalid'};
 const sourceAge=+at-Date.parse(value.last_source_checked_at||'');
 if(value.status==='stale'||value.status==='held_source_error'||!Number.isFinite(sourceAge)||
   sourceAge< -60000||sourceAge>STALE_MS)
  return {...empty,status:value.status==='held_source_error'?'held_source_error':'stale'};
 return {
  status:'verified_source_receipt',
  source_status:value.status,
  last_source_checked_at:value.last_source_checked_at,
  review_candidates:value.review_candidates,
  sources_observed:(value.awards_observed||0)+(value.transactions_observed||0)+(value.reported_subawards_observed||0),
  newly_seen:(value.new_awards||0)+(value.new_transactions||0)+(value.new_subawards||0),
  receipt_hash:value.receipt_hash,
  source_request_performed:value.source_request_performed===true,
  execution_authorized:false
 };
}
export async function runUsFundingHistory({
 outDir,now=new Date(),fetcher=globalThis.fetch,enabled=true
}={}){
 const at=now instanceof Date?now:new Date(now);
 if(!Number.isFinite(at.getTime()))fail('us_funding_clock_invalid');
 const out=path.resolve(outDir||'');
 if(!outDir||!path.isAbsolute(out))fail('us_funding_absolute_output_required');
 ensurePrivateDir(out);
 const stateFile=path.join(out,'state.json');
 const previous=readPrivateJson(stateFile);
 if(previous&&previous.schema!==STATE_SCHEMA)fail('us_funding_state_schema_mismatch');
 const previousAttempt=Date.parse(previous?.last_attempt_at||'');
 if(Number.isFinite(previousAttempt)&&previousAttempt>+at+60000)fail('us_funding_clock_rollback');
 const lastSuccess=Date.parse(previous?.last_success_at||'');
 const due=enabled&&(!previous||!Number.isFinite(previousAttempt)||
  +at-previousAttempt>=(previous?.last_outcome==='error'?3600000:REFRESH_MS));
 if(!enabled){
  const report=buildReceipt({now:at,status:'held_source_error',lastSourceCheckedAt:null,
   sourceError:'source_adapter_not_enabled',sourceRequestPerformed:false});
  writePrivateJson(out,'latest.json',report);
  writePrivateJson(out,'queue.json',{
   schema:'evercraft.kaidance.us-funding-review-queue.v1',
   observed_at:at.toISOString(),execution_authorized:false,candidates:[],
   no_external_contacts:true,no_bids_submitted:true,no_payments:true
  });
  return {report,state:previous};
 }
 if(!due){
  const fresh=Number.isFinite(lastSuccess)&&+at-lastSuccess<=STALE_MS;
  const report=buildReceipt({now:at,status:fresh?'cooldown':'stale',
   lastSourceCheckedAt:previous?.last_success_at,
   awards:fresh?(previous?.active_awards||[]):[],
   subawards:fresh?(previous?.active_subawards||[]):[],
   transactions:fresh?(previous?.active_transactions||[]):[],
   coverage:previous?.coverage||{},newCounts:{},sourceRequestPerformed:false});
  writePrivateJson(out,'latest.json',report);
  writePrivateJson(out,'queue.json',{
   schema:'evercraft.kaidance.us-funding-review-queue.v1',
   observed_at:at.toISOString(),execution_authorized:false,
   candidates:report.review_candidates.map(row=>({
    work_key:row.work_key,award_id:row.award_id,recipient_name:row.recipient_name,
    state:row.place_of_performance_state,source_url:row.source_url,
    next_action:'verify_prime_recipient_current_need_buyer_and_purchasing_route',
    named_buyer_verified:false,available_subcontract_budget_usd:null,
    outreach_authorized:false,application_authorized:false
   })),
   no_external_contacts:true,no_bids_submitted:true,no_payments:true
  });
  return {report,state:previous};
 }
 const start=new Date(+at-45*86400000).toISOString().slice(0,10);
 const end=at.toISOString().slice(0,10);
 const filter={
  award_type_codes:AWARD_TYPES,
  time_period:[{start_date:start,end_date:end,date_type:'action_date'}],
  place_of_performance_locations:PNW_LOCATIONS
 };
 let awards=[],transactions=[],subawards=[],coverage={
  award_pages_fetched:0,award_pages_truncated:false,
  transaction_awards_attempted:0,transaction_awards_complete:0,
  transaction_awards_incomplete:0,subaward_awards_attempted:0,
  subaward_awards_complete:0,subaward_awards_incomplete:0,
  states_queried:['WA','OR','ID','MT','AK'],award_types_queried:AWARD_TYPES
 };
 let sourceError=null;
 try{
  const byId=new Map();
  for(let page=1;page<=MAX_AWARD_PAGES;page++){
   const payload=await postJson(fetcher,'/search/spending_by_award/',{
    filters:filter,fields:AWARD_FIELDS,limit:PAGE_LIMIT,page,
    sort:'Base Obligation Date',order:'desc',subawards:false
   });
   if(!Array.isArray(payload.results)||!safePageMetadata(payload.page_metadata))
    fail('us_funding_award_payload_invalid');
   coverage.award_pages_fetched++;
   for(const raw of payload.results){
    const row=normalizeUsAwardRecord(raw,{observedAt:at.toISOString()});
    if(row&&row.place_of_performance_state)byId.set(row.award_id,row);
   }
   if(!payload.page_metadata.hasNext)break;
   if(page===MAX_AWARD_PAGES)coverage.award_pages_truncated=true;
  }
  awards=[...byId.values()].sort((a,b)=>
   (b.last_modified_date||b.base_obligation_date||'').localeCompare(a.last_modified_date||a.base_obligation_date||'')||
   a.award_id.localeCompare(b.award_id));
  const detailAwards=awards.filter(a=>a.generated_internal_id).slice(0,MAX_DETAIL_AWARDS);
  for(const award of detailAwards){
   coverage.transaction_awards_attempted++;
   try{
    const payload=await postJson(fetcher,'/transactions/',{
     award_id:award.generated_internal_id,page:1,limit:DETAIL_LIMIT,sort:'action_date',order:'desc'
    });
    if(!Array.isArray(payload.results)||!safePageMetadata(payload.page_metadata))
     fail('us_funding_transaction_payload_invalid');
    const rows=payload.results.map(normalizeUsTransaction).filter(Boolean);
    const complete=payload.page_metadata.hasNext===false&&rows.length===payload.results.length&&
     rows.every(x=>x.federal_action_obligation_usd!==null);
    award.obligation_transaction_count=rows.length;
    award.obligation_coverage=complete?'all_returned_transactions_read':'partial_or_unclassified_transactions';
    award.cumulative_transaction_obligation_usd=complete&&rows.length?
     rows.reduce((sum,row)=>sum+row.federal_action_obligation_usd,0):null;
    if(complete)coverage.transaction_awards_complete++;
    else coverage.transaction_awards_incomplete++;
    for(const row of rows)transactions.push({...row,award_id:award.award_id,
     recipient_name:award.recipient_name,source_url:award.source_url});
   }catch{
    award.obligation_coverage='source_read_failed';
    award.cumulative_transaction_obligation_usd=null;
    coverage.transaction_awards_incomplete++;
   }
   coverage.subaward_awards_attempted++;
   try{
    const payload=await postJson(fetcher,'/subawards/',{
     award_id:award.generated_internal_id,page:1,limit:100,sort:'action_date',order:'desc'
    });
    if(!Array.isArray(payload.results)||!safePageMetadata(payload.page_metadata))
     fail('us_funding_subaward_payload_invalid');
    const rows=payload.results.map(raw=>normalizeUsSubaward(raw,{
     primeAwardId:award.award_id,primeRecipientName:award.recipient_name,observedAt:at.toISOString()
    })).filter(Boolean);
    const complete=payload.page_metadata.hasNext===false&&rows.length===payload.results.length&&
     rows.every(x=>x.reported_subaward_amount_usd!==null);
    award.reported_subaward_count=rows.length;
    award.subaward_coverage=rows.length===0?'no_reported_records':
     complete?'reported_records_read':'partial_or_unclassified_records';
    award.reported_subaward_amount_usd=complete&&rows.length?
     rows.reduce((sum,row)=>sum+row.reported_subaward_amount_usd,0):null;
    if(complete)coverage.subaward_awards_complete++;
    else coverage.subaward_awards_incomplete++;
    subawards.push(...rows);
   }catch{
    award.subaward_coverage='source_read_failed';
    award.reported_subaward_amount_usd=null;
    coverage.subaward_awards_incomplete++;
   }
  }
  const oldAwards=new Set(previous?.seen_awards||[]);
  const oldTransactions=new Set(previous?.seen_transactions||[]);
  const oldSubawards=new Set(previous?.seen_subawards||[]);
  const newCounts={
   awards:previous?awards.filter(x=>!oldAwards.has(x.award_id)).length:0,
   transactions:previous?transactions.filter(x=>!oldTransactions.has(x.transaction_id)).length:0,
   subawards:previous?subawards.filter(x=>!oldSubawards.has(x.subaward_record_id)).length:0
  };
  const history=[...(previous?.record_history||[])];
  for(const row of awards){
   const recordHash=HASH({...row,observed_at:null});
   if(!history.some(x=>x.record_hash===recordHash))
    history.push({record_type:'award_snapshot',record_key:row.award_id,record_hash:recordHash,observed_at:at.toISOString(),record:row});
  }
  for(const row of transactions){
   const recordHash=HASH(row);
   if(!history.some(x=>x.record_hash===recordHash))
    history.push({record_type:'transaction',record_key:row.transaction_id,record_hash:recordHash,observed_at:at.toISOString(),record:row});
  }
  for(const row of subawards){
   const recordHash=HASH(row);
   if(!history.some(x=>x.record_hash===recordHash))
    history.push({record_type:'subaward',record_key:row.subaward_record_id,record_hash:recordHash,observed_at:at.toISOString(),record:row});
  }
  const state={
   schema:STATE_SCHEMA,last_attempt_at:at.toISOString(),last_success_at:at.toISOString(),
   last_outcome:'success',seen_awards:[...new Set([...(previous?.seen_awards||[]),...awards.map(x=>x.award_id)])].slice(-MAX_HISTORY),
   seen_transactions:[...new Set([...(previous?.seen_transactions||[]),...transactions.map(x=>x.transaction_id)])].slice(-MAX_HISTORY),
   seen_subawards:[...new Set([...(previous?.seen_subawards||[]),...subawards.map(x=>x.subaward_record_id)])].slice(-MAX_HISTORY),
   record_history:history.slice(-MAX_HISTORY),active_awards:awards,active_transactions:transactions,
   active_subawards:subawards,coverage
  };
  const report=buildReceipt({now:at,status:'fetched',lastSourceCheckedAt:at.toISOString(),
   awards,subawards,transactions,coverage,newCounts,sourceRequestPerformed:true});
  writePrivateJson(out,'latest.json',report);
  writePrivateJson(out,'queue.json',{
   schema:'evercraft.kaidance.us-funding-review-queue.v1',
   observed_at:at.toISOString(),execution_authorized:false,
   candidates:report.review_candidates.map(row=>({
    work_key:row.work_key,award_id:row.award_id,recipient_name:row.recipient_name,
    state:row.place_of_performance_state,source_url:row.source_url,
    next_action:'verify_prime_recipient_current_need_buyer_and_purchasing_route',
    named_buyer_verified:false,available_subcontract_budget_usd:null,
    outreach_authorized:false,application_authorized:false
   })),
   no_external_contacts:true,no_bids_submitted:true,no_payments:true
  });
  writePrivateJson(out,'state.json',state);
  return {report,state};
 }catch(error){
  sourceError=/^us_funding_[a-z0-9_]+$/.test(String(error?.message||''))?
   String(error.message):'us_funding_source_unavailable';
  const state={
   schema:STATE_SCHEMA,last_attempt_at:at.toISOString(),
   last_success_at:previous?.last_success_at||null,last_outcome:'error',
   seen_awards:previous?.seen_awards||[],seen_transactions:previous?.seen_transactions||[],
   seen_subawards:previous?.seen_subawards||[],record_history:previous?.record_history||[],
   active_awards:[],active_transactions:[],active_subawards:[],coverage
  };
  const report=buildReceipt({now:at,status:'held_source_error',
   lastSourceCheckedAt:previous?.last_success_at,coverage,newCounts:{},
   sourceError,sourceRequestPerformed:true});
  writePrivateJson(out,'latest.json',report);
  writePrivateJson(out,'queue.json',{
   schema:'evercraft.kaidance.us-funding-review-queue.v1',
   observed_at:at.toISOString(),execution_authorized:false,candidates:[],
   no_external_contacts:true,no_bids_submitted:true,no_payments:true
  });
  writePrivateJson(out,'state.json',state);
  return {report,state};
 }
}
