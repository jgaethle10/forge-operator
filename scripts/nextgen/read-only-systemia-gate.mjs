#!/usr/bin/env node
/**
 * NextGen read-only evidence gate.
 * No login, tokens, customer records, environment dump, network, writes, or mutations.
 * A local supervisor receipt is NOT independent Yard/Passport attestation.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';

const SHA=(body)=>'sha256:'+createHash('sha256').update(JSON.stringify(body)).digest('hex');
const MAX_AGE_MS=15*60*1000;
const SERVICES=[
  'evercraft-local-organism.service',
  'evercraft-systemia-internal-ops.service',
  'evercraft-fabric-nextgen.service',
  'evercraft-demand-command.service',
  'evercraft-node002-agent.service',
  'evercraft-node002-outbound-worker.service',
  'evercraft-edge-hp-v05.service',
  'evercraft-aiw-api.service',
];
const CYCLES=['kaidance-company-heartbeat','kaidance-worlds-saban-review'];
const allowedTimestamp=(v,now)=>{
  const t=Date.parse(String(v||''));
  return Number.isFinite(t)&&t<=now+60_000&&now-t>=0&&now-t<=MAX_AGE_MS;
};
function protectedFile(file,maxBytes=2*1024*1024){
  const absolute=path.resolve(file);
  // Reject symlinks on the full path. Do not traverse redirected private stores.
  let current=path.parse(absolute).root;
  for(const segment of absolute.slice(current.length).split(path.sep).filter(Boolean)){
    current=path.join(current,segment);
    if(fs.lstatSync(current).isSymbolicLink())throw Error('symlink_rejected');
  }
  const stat=fs.statSync(absolute);
  if(!stat.isFile()||(stat.mode&0o077)!==0)throw Error('private_mode_required');
  if(stat.size>maxBytes)throw Error('private_file_too_large');
  return fs.readFileSync(absolute,'utf8');
}
function readJson(file){
  try{return {ok:true,data:JSON.parse(protectedFile(file))}}catch{return {ok:false,data:null}}
}
function readCycleReceipts(file,now){
  let body;
  try{
    // Bound the historical ledger read to a tail. Even when very large, only 2 MiB
    // is read, while preserving the first complete newline when the tail is partial.
    const fd=fs.openSync(file,'r');
    try{
      const stat=fs.fstatSync(fd);
      if(!stat.isFile()||(stat.mode&0o077)!==0)throw Error('mode');
      const amount=Math.min(stat.size,2*1024*1024);
      const start=stat.size-amount;
      const bytes=Buffer.alloc(amount);
      fs.readSync(fd,bytes,0,amount,start);
      body=bytes.toString('utf8');
      if(start>0)body=body.slice(body.indexOf('\n')+1);
    }finally{fs.closeSync(fd)}
    if(fs.realpathSync(file)!==path.resolve(file))throw Error('symlink');
  }catch{return {ok:false,reason:'receipts_missing_or_unsafe',byService:{}}}
  const rows=body.trim()?body.trim().split('\n'):[];
  const byService={};
  for(const row of rows){
    let rec;
    try{rec=JSON.parse(row)}catch{return {ok:false,reason:'receipt_parse_failed',byService:{}}}
    if(rec?.schema!=='evercraft.systemia.resident-supervisor-receipt.v1')return {ok:false,reason:'receipt_schema_invalid',byService:{}};
    const {receipt_hash:claimed,...body}=rec;
    if(typeof claimed!=='string'||claimed!==SHA(body))return {ok:false,reason:'receipt_hash_mismatch',byService:{}};
    if(rec.type==='cycle.completed'&&CYCLES.includes(rec.service_key)&&rec.exit_code===0){
      (byService[rec.service_key]??=[]).push({at:Date.parse(rec.at),hash:claimed});
    }
  }
  return {ok:true,reason:null,byService};
}
export function inspectSupervisorEvidence({organismRoot,now=Date.now()}={}){
  if(typeof organismRoot!=='string'||!path.isAbsolute(organismRoot)||!Number.isFinite(now)){
    throw new TypeError('absolute_root_and_numeric_clock_required');
  }
  const core=path.join(organismRoot,'compute','services','systemia-core');
  const supervisor=path.join(core,'supervisor');
  const healthRow=readJson(path.join(supervisor,'health.json'));
  const bound=readJson(path.join(supervisor,'deployment-receipt.json'));
  const output={supervisor:'HOLD',reason:null,services:{},private_heartbeat_evidence:'NOT_FULLY_VERIFIED'};
  if(!healthRow.ok||!bound.ok){
    output.reason='private_supervisor_files_unavailable_or_unsafe';
    return output;
  }
  const h=healthRow.data,b=bound.data;
  if(h?.schema!=='evercraft.systemia.resident-supervisor-health.v1'||
     b?.schema!=='evercraft.systemia.core-deployment-binding.v1'||
     h.running!==true||!allowedTimestamp(h.observed_at,now)||
     typeof h.deployment_receipt!=='string'||h.deployment_receipt!==b.receipt_ref){
    output.reason='private_supervisor_binding_or_freshness_hold';
    return output;
  }
  output.supervisor='FRESH_BOUND_LOCAL_STATE';
  output.service_count=Number.isSafeInteger(h.service_count)?h.service_count:null;
  const receipts=readCycleReceipts(path.join(supervisor,'receipts.jsonl'),now);
  if(!receipts.ok){
    output.reason=receipts.reason;
    return output;
  }
  const serviceRows=Array.isArray(h.services)?h.services:[];
  for(const key of CYCLES){
    const target=serviceRows.filter(r=>r?.service_key===key);
    const completed=receipts.byService[key]||[];
    const previous=completed.at(-2),latest=completed.at(-1);
    let status='HOLD';
    if(target.length===1&&latest&&previous&&
       target[0].last_exit_code===0&&
       ['running','idle'].includes(target[0].status)&&
       Number.isSafeInteger(target[0].run_count)&&target[0].run_count>=2&&
       Number.isFinite(previous.at)&&Number.isFinite(latest.at)&&
       latest.at-previous.at>=120000&&latest.at-previous.at<=3600000&&
       allowedTimestamp(new Date(latest.at).toISOString(),now)&&
       Math.abs(Date.parse(target[0].last_completed_at)-latest.at)<=60000&&
       target[0].last_receipt_hash===latest.hash){
         status='LOCAL_CYCLE_RECEIPTS_VERIFIED';
    }
    output.services[key]={
      status,
      completed_cycles_in_tail:completed.length,
      latest_completed_at:latest&&Number.isFinite(latest.at)?new Date(latest.at).toISOString():null
    };
  }
  output.local_supervisor_cycles_verified=
    CYCLES.every(key=>output.services[key].status==='LOCAL_CYCLE_RECEIPTS_VERIFIED');
  output.reason=output.local_supervisor_cycles_verified?null:'required_cycle_receipts_missing_stale_or_inconsistent';
  return output;
}
function safeRun(program,args){
  try{return execFileSync(program,args,{encoding:'utf8',timeout:2500,maxBuffer:128*1024,stdio:['ignore','pipe','ignore']}).trim()}catch{return ''}
}
function unitStatus(unit){
  const raw=safeRun('systemctl',['--user','show',unit,'-p','ActiveState','-p','MainPID','--no-pager']);
  const data=Object.fromEntries(raw.split('\n').map(line=>line.split(/=(.*)/s).slice(0,2)).filter(a=>a.length===2));
  const pid=Number(data.MainPID);
  const status={active:data.ActiveState==='active',source_commit:null};
  if(Number.isInteger(pid)&&pid>0){
    try{
      const cwd=fs.realpathSync('/proc/'+pid+'/cwd');
      const sha=safeRun('git',['-C',cwd,'rev-parse','--verify','HEAD']);
      if(/^[a-f0-9]{40}$/.test(sha))status.source_commit=sha;
    }catch{/* no readable cwd */}
  }
  return status;
}
function privateDirSummary(dir){
  try{
    const st=fs.lstatSync(dir);
    if(!st.isDirectory()||st.isSymbolicLink())return {present:false,latest_file_mtime:null};
    let newest=0,checked=0;
    // Directory timestamps are context, not evidence of payment or sales.
    for(const entry of fs.readdirSync(dir,{withFileTypes:true}).slice(0,1500)){
      if(!entry.isFile()||entry.name.startsWith('.'))continue;
      const file=path.join(dir,entry.name);
      const t=fs.lstatSync(file);
      if(t.isFile()&&!t.isSymbolicLink()){newest=Math.max(newest,t.mtimeMs);checked++}
    }
    return {present:true,files_inspected:checked,latest_file_mtime:newest?new Date(newest).toISOString():null};
  }catch{return {present:false,latest_file_mtime:null}}
}
function args(){
  const at=process.argv.indexOf('--root');
  if(at>=0&&!process.argv[at+1])throw Error('root_argument_missing');
  if(process.argv.some(a=>a.startsWith('--')&&a!=='--root'))throw Error('unknown_argument');
  return at>=0?path.resolve(process.argv[at+1]):path.join(os.homedir(),'.local','state','evercraft','organism');
}
if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(new URL(import.meta.url).pathname)){
  try{
    const root=args();
    const units=Object.fromEntries(SERVICES.map(unit=>[unit,unitStatus(unit)]));
    const running=units['evercraft-local-organism.service'];
    const evidence=inspectSupervisorEvidence({organismRoot:root});
    const revenue=privateDirSummary(path.join(os.homedir(),'.local','state','evercraft-revenue-desk'));
    console.log(JSON.stringify({
      schema:'evercraft.nextgen.read-only-evidence-gate.v1',
      observed_at:new Date().toISOString(),
      unit_status:units,
      supervisor_evidence:evidence,
      revenue_desk_private_state:revenue,
      qualified_buyer_proof:'NOT_ASSESSED',
      paid_revenue_proof:'NOT_ASSESSED',
      atlas_private_api_activation:'NOT_ASSESSED',
      live_source_status:running?.source_commit?'SOURCE_REVISION_READ_FROM_RUNNING_PID':'SOURCE_UNKNOWN',
      independent_yard_attestation:'NOT_ASSESSED',
      runtime_mutations:0,
      scheduler_mutations:0
    },null,2));
  }catch{
    process.stderr.write('NEXTGEN_EVIDENCE_GATE=HOLD_INVALID_ARGUMENT\n');
    process.exitCode=2;
  }
}
