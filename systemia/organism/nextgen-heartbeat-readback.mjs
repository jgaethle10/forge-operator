#!/usr/bin/env node
// Owner-local, read-only heartbeat readback. No application code imports or writes.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

export const VERSION='evercraft.systemia.nextgen-heartbeat-readback.v1';
const MAX_AGE=15*60_000, TICK=300_000, MAX_JSON=2*1024*1024, MAX_TAIL=2*1024*1024;
const COMPANY='kaidance-company-heartbeat', WORLDS='kaidance-worlds-saban-review';
const SHA=value=>'sha256:'+createHash('sha256').update(JSON.stringify(value)).digest('hex');
class Hold extends Error{constructor(code){super(code);this.code=code}}
const fail=code=>{throw new Hold(code)};
function time(value,now){
 const t=Date.parse(value);
 if(!Number.isFinite(t)||t>now+60_000||now-t>MAX_AGE)fail('evidence_missing_or_stale');
 return t;
}
function safeFile(root,relative,{maxSize=MAX_JSON}={}){
 let p=root;
 for(const part of relative.split('/')){
  if(!part||part==='.'||part==='..')fail('invalid_path');
  p=path.join(p,part);
  if(fs.lstatSync(p).isSymbolicLink())fail('private_symlink_refused');
 }
 const st=fs.lstatSync(p);
 if(!st.isFile()||(st.mode&0o077)!==0)fail('private_file_mode_refused');
 if(st.size<=0||st.size>maxSize)fail('private_file_size_refused');
 return p;
}
function json(root,relative){return JSON.parse(fs.readFileSync(safeFile(root,relative),'utf8'))}
function receiptTail(root){
 const f=safeFile(root,'compute/services/systemia-core/supervisor/receipts.jsonl',
  {maxSize:1024*1024*1024});
 const fd=fs.openSync(f,'r');let source='',offset=0;
 try{
  const size=fs.fstatSync(fd).size,n=Math.min(size,MAX_TAIL);
  offset=size-n;
  const buffer=Buffer.alloc(n);
  fs.readSync(fd,buffer,0,n,offset);
  source=buffer.toString('utf8');
 }finally{fs.closeSync(fd)}
 if(offset>0)source=source.slice(source.indexOf('\n')+1);
 return source.trim().split('\n').filter(Boolean).map(line=>{
  const v=JSON.parse(line);
  if(v.schema!=='evercraft.systemia.resident-supervisor-receipt.v1')
   fail('resident_receipt_schema_mismatch');
  const {receipt_hash,...body}=v;
  if(receipt_hash!==SHA(body))fail('resident_receipt_hash_mismatch');
  return v;
 });
}
function cycles(health,rows,key,now){
 const services=(health.services||[]).filter(x=>x.service_key===key);
 if(services.length!==1)fail('service_unavailable_or_duplicate');
 const service=services[0];
 if(key===WORLDS&&service.status==='disabled'&&
    service.hold_reason==='optional_environment_not_configured'&&
    service.run_count===0&&service.last_exit_code==null&&
    service.last_completed_at==null){
   const disabled=rows.filter(x=>x.type==='cycle.disabled'&&x.service_key===key&&
     x.reason==='optional_environment_not_configured');
   const last=disabled.at(-1);
   if(!last||last.receipt_hash!==service.last_receipt_hash)
     fail('optional_disabled_receipt_not_verified');
   time(last.at,now);
   return {state:'OPTIONAL_NOT_ADMITTED',reason:'optional_environment_not_configured',
     last_observed_at:last.at,completed_in_tail:0};
 }
 if(!['idle','running','healthy'].includes(service.status)||
    service.last_exit_code!==0||!Number.isSafeInteger(service.run_count)||
    service.run_count<2)fail('service_not_healthy');
 const completed=rows.filter(x=>x.type==='cycle.completed'&&x.service_key===key);
 if(completed.length<2)fail('two_completed_cycles_not_evidenced');
 const pair=completed.slice(-2);
 if(pair.some(x=>x.exit_code!==0))fail('latest_cycle_failed');
 const prior=Date.parse(pair[0].at), latest=time(pair[1].at,now);
 if(!Number.isFinite(prior)||latest-prior<120_000||latest-prior>3_600_000)
  fail('cycle_spacing_mismatch');
 if(Math.abs(Date.parse(service.last_completed_at)-latest)>60_000||
    !Number.isFinite(Date.parse(service.last_completed_at)))
  fail('supervisor_cycle_mismatch');
 return {state:'RECENT_RECEIPTED_CYCLES',completed_in_tail:completed.length,
  last_completed_at:new Date(latest).toISOString(),age_seconds:Math.round((now-latest)/1000)};
}
function companyLatest(root,now){
 const base='compute/services/systemia-core/workspace/kaidance-company-heartbeat/';
 const receipt=json(root,base+'latest.json'), state=json(root,base+'state.json');
 if(receipt.schema!=='evercraft.kaidance.company-heartbeat.v1'||
   state.schema!=='evercraft.kaidance.company-heartbeat-state.v1'||
   receipt.heartbeat_seconds!==300||!Number.isSafeInteger(receipt.tick)||
   receipt.tick!==state.tick)fail('company_report_state_mismatch');
 const t=time(receipt.observed_at,now);
 if(receipt.tick!==Math.floor(t/TICK))fail('company_tick_not_observation_bucket');
 return {state:'CURRENT_COMPANY_RECEIPT',tick:receipt.tick,observed_at:new Date(t).toISOString(),
  age_seconds:Math.round((now-t)/1000)};
}
export function inspectNextgenHeartbeat({
 root=path.join(os.homedir(),'.local/state/evercraft/organism'),now=Date.now()
}={}){
 const result={schema:VERSION,state:'HOLD',observed_at:new Date(now).toISOString(),
  source:'existing_private_supervisor_and_company_receipts',
  boundaries:{read_only:true,source_execution:false,new_scheduler:false,
   live_process_source_attested:false,remote_worker_delivery_attested:false,
   payment_or_revenue_attested:false},checks:{}};
 const scope=path.resolve(root);
 function check(name,fn){
  try{
   const finding=fn();
   result.checks[name]={ok:finding?.state!=='OPTIONAL_NOT_ADMITTED',...finding};
  }
  catch(e){result.checks[name]={ok:false,reason:e instanceof Hold?e.code:
     'private_evidence_missing_or_invalid'}}
 }
 let health,rows;
 check('supervisor',()=>{
  if(!path.isAbsolute(root)||fs.lstatSync(scope).isSymbolicLink()||
     !fs.lstatSync(scope).isDirectory())fail('state_root_invalid');
  health=json(scope,'compute/services/systemia-core/supervisor/health.json');
  if(health.schema!=='evercraft.systemia.resident-supervisor-health.v1'||
      health.running!==true)fail('supervisor_not_running');
  const observed=time(health.observed_at,now);
  const binding=json(scope,'compute/services/systemia-core/supervisor/deployment-receipt.json');
  if(binding.schema!=='evercraft.systemia.core-deployment-binding.v1'||
    !binding.receipt_ref||binding.receipt_ref!==health.deployment_receipt)
    fail('deployment_binding_mismatch');
  rows=receiptTail(scope);
  return {state:'FRESH_PRIVATE_SUPERVISOR',
    observed_at:new Date(observed).toISOString(),services_listed:health.services?.length??null};
 });
 for(const key of [COMPANY,WORLDS])check(key,()=>{
  if(!health||!rows)fail('supervisor_evidence_unavailable');
  return cycles(health,rows,key,now);
 });
 check('company_latest',()=>companyLatest(scope,now));
 result.state=result.checks.supervisor?.ok&&result.checks[COMPANY]?.ok&&
   result.checks.company_latest?.ok?'COMPANY_HEARTBEAT_VERIFIED':'HOLD';
 result.worlds_review_cycle_state=result.checks[WORLDS]?.ok?
   'RECENT_RECEIPTED_CYCLES':
   result.checks[WORLDS]?.state==='OPTIONAL_NOT_ADMITTED'?
   'OPTIONAL_NOT_ADMITTED':'HOLD_SEPARATE_GATE';
 return result;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.argv.length!==2){
  console.log(JSON.stringify({schema:VERSION,state:'HOLD',reason:'no_cli_arguments_accepted'}));
  process.exitCode=2;
 }else{
  const result=inspectNextgenHeartbeat();
  console.log(JSON.stringify(result,null,2));
  if(result.state!=='COMPANY_HEARTBEAT_VERIFIED')process.exitCode=2;
 }
}
