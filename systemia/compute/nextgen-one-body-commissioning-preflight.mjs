#!/usr/bin/env node
// Read-only operator preflight. No scheduling, activation, fetch, credentials,
// provider call, service restart or automatic promotion.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {observeReleaseAdmission} from './local-organism-release-admission.mjs';
import {planOwnedCompanyHeartbeat} from './kaidance-company-resident-admission.mjs';
const PIN=/^[a-f0-9]{40}$/;
const NODE='evercraft-node002-nextgen';
const SERVICE='evercraft-local-organism.service';
const WATCH='evercraft-local-organism-health.service';
const TIMER='evercraft-local-organism-health.timer';
const clock=x=>new Date(x).getTime();
const fresh=(stamp,now,limit)=>Number.isFinite(Date.parse(stamp))&&now-Date.parse(stamp)>=0&&now-Date.parse(stamp)<=limit;
const base={schema:'evercraft.nextgen.one-body-commissioning-preflight.v1',activation_authorized:false,
 execution_authorized:false,remote_access_verified:false,estate_single_clock_verified:false,production_mutations:0};
export function classifyCommissioning({active,candidate,main,now,admission,source,watch,timerActive,watchBinding,report,state,queue}={}){
 const n=clock(now);
 const checks={
  exact_pins:[active,candidate,main].every(v=>PIN.test(v||''))&&active!==candidate&&Number.isFinite(n),
  active_release:admission?.schema==='evercraft.nextgen.release-admission-observation.v1'&&
   admission.status==='release_binding_observed'&&admission.activation_authorized===false&&
   ['process_active','process_stable','cwd_matches','release_env_matches','git_head_matches','startup_receipt_present','startup_receipt_matches'].every(k=>admission[k]===true),
  candidate_source:source?.clean===true&&source?.head===candidate&&source?.activeAncestor===true&&source?.mainAncestor===true,
  watchdog_binding:timerActive===true&&watchBinding===true
 };
 const w=watch?.state==='recovered'?watch.after:watch;
 checks.watchdog_fresh=watch?.schema==='evercraft.local-organism-health-watch.v1'&&
  ['healthy','recovered'].includes(watch.state)&&fresh(watch.observed_at,n,180000)&&
  w?.service_state==='active'&&w.node_id===NODE&&w.nodeseed_health?.ok===true&&
  w.release_current===true&&w.organism_release_ref===active&&w.source_release_ref===active;
 checks.committed_company_tick=report?.schema==='evercraft.kaidance.company-heartbeat.v1'&&
  state?.schema==='evercraft.kaidance.company-heartbeat-state.v1'&&
  queue?.schema==='evercraft.kaidance.company-heartbeat.queue.v1'&&report.heartbeat_seconds===300&&
  Number.isSafeInteger(state.tick)&&state.tick>=0&&report.tick===state.tick&&
  report.observed_at===state.observed_at&&queue.observed_at===state.observed_at&&
  Math.floor(Date.parse(state.observed_at)/300000)===state.tick&&fresh(state.observed_at,n,600000)&&
  queue.execution_authorized===false&&queue.no_remote_work_dispatched===true;
 const ok=Object.values(checks).every(v=>v===true);
 return {...base,status:ok?'READONLY_PREFLIGHT_PASSED_REVIEW_REQUIRED':'HOLD',checks,
  ...(ok?{active_release:active,candidate_release:candidate,main_snapshot:main,observed_company_tick:state.tick}:{}),
  independent_ci_and_rollback_review_required:true,physical_peer_clock_check_required:true};
}
function privateDir(dir){
 if(typeof dir!=='string'||!path.isAbsolute(dir)||path.resolve(dir)!==dir||fs.realpathSync(dir)!==dir)throw Error('private_dir');
 const s=fs.lstatSync(dir);
 if(!s.isDirectory()||s.uid!==process.getuid()||(s.mode&0o077))throw Error('private_dir');
 return dir;
}
function readPrivate(file){
 privateDir(path.dirname(file));
 if(fs.realpathSync(file)!==file)throw Error('private_file');
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const s=fs.fstatSync(fd),max=2*1024*1024;
  if(!s.isFile()||s.uid!==process.getuid()||(s.mode&0o077)||s.nlink!==1||s.size>max)throw Error('private_file');
  const bytes=Buffer.alloc(s.size+1);let n=0;
  while(n<bytes.length){const k=fs.readSync(fd,bytes,n,bytes.length-n,null);if(!k)break;n+=k;}
  const end=fs.fstatSync(fd);
  if(n!==s.size||end.size!==s.size||end.mtimeMs!==s.mtimeMs)throw Error('changed');
  return bytes.subarray(0,n).toString('utf8');
 }finally{fs.closeSync(fd);}
}
const command=(name,args)=>execFileSync(name,args,{encoding:'utf8',timeout:10000,maxBuffer:256*1024,
 env:{...process.env,GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0'}}).trim();
// Use the exact existing local-organism -> Core workspace contract, not
// a directory discovered by scanning or supplied by a browser.
export function resolveCurrentCommissioningInputs({home,workingDirectory,startEpochSeconds,candidate,main}={}){
 if(typeof home!=='string'||!path.isAbsolute(home)||path.resolve(home)!==home||
  ![candidate,main].every(x=>PIN.test(x||''))||!Number.isSafeInteger(startEpochSeconds)||startEpochSeconds<=0)
  throw Error('commissioning_inputs');
 const releases=path.join(home,'.local/share/evercraft/releases/forge-operator');
 const active=path.basename(workingDirectory||'');
 if(!PIN.test(active)||workingDirectory!==path.join(releases,active)||active===candidate)
  throw Error('active_release_binding');
 const companyOutDir=planOwnedCompanyHeartbeat({enabled:true,workspaceRoot:path.join(home,
  '.local/state/evercraft/organism/compute/services/systemia-core/workspace')}).out_dir;
 return {active,candidate,main,notBefore:new Date(startEpochSeconds*1000).toISOString(),companyOutDir};
}
export function observeCurrentCommissioning({candidate,main}={}){
 try{
  if(process.platform!=='linux'||process.getuid()===0)throw Error('host');
  const prop=k=>command('systemctl',['--user','show',SERVICE,'-p',k,'--value']);
  const workingDirectory=prop('WorkingDirectory'),started=prop('ExecMainStartTimestamp');
  if(!started||started==='n/a')throw Error('startup_time');
  // GNU date parses systemd's timezone-bearing timestamp without shell evaluation.
  const seconds=command('date',['--date',started,'+%s']);
  if(!/^\d+$/.test(seconds))throw Error('startup_time');
  const input=resolveCurrentCommissioningInputs({home:os.userInfo().homedir,workingDirectory,
   startEpochSeconds:Number(seconds),candidate,main});
  const result=observeCommissioning(input);
  if(prop('WorkingDirectory')!==workingDirectory||prop('ExecMainStartTimestamp')!==started)
   return {...base,status:'HOLD',reason:'active_service_changed'};
  return result;
 }catch{return {...base,status:'HOLD',reason:'current_release_discovery_unavailable'};}
}
export function observeCommissioning({active,candidate,main,notBefore,companyOutDir}={}){
 try{
  if(process.platform!=='linux'||process.getuid()===0||![active,candidate,main].every(x=>PIN.test(x||''))||
    !Number.isFinite(Date.parse(notBefore)))throw Error('inputs');
  const home=os.userInfo().homedir,root=privateDir(path.join(home,'.local/state/evercraft/organism'));
  const releases=path.join(home,'.local/share/evercraft/releases/forge-operator');
  const target=path.join(releases,candidate),running=path.join(releases,active);
  const expectedOut=planOwnedCompanyHeartbeat({enabled:true,workspaceRoot:path.join(root,'compute/services/systemia-core/workspace')}).out_dir;
  if(fs.realpathSync(target)!==target||fs.realpathSync(running)!==running||companyOutDir!==expectedOut)
   throw Error('paths');
  privateDir(companyOutDir);
  const git=(...args)=>command('git',['-C',target,...args]);
  const ancestor=pin=>{try{git('merge-base','--is-ancestor',pin,candidate);return true}catch{return false}};
  const source={head:git('rev-parse','HEAD'),clean:git('status','--porcelain','--untracked-files=normal')==='',
   activeAncestor:ancestor(active),mainAncestor:ancestor(main)};
  const proof=()=>observeReleaseAdmission({expected:active,notBefore:Date.parse(notBefore),home});
  const admission=proof();
  const timerActive=command('systemctl',['--user','is-active',TIMER])==='active';
  const watchBinding=command('systemctl',['--user','show',WATCH,'-p','WorkingDirectory','--value'])===running;
  const files=[path.join(root,'health-watch.json'),...['latest.json','state.json','queue.json'].map(x=>path.join(companyOutDir,x))];
  const bytes=files.map(readPrivate),[watch,report,state,queue]=bytes.map(JSON.parse);
  // Reject inconsistent snapshots across concurrent heartbeat/watchdog writes.
  if(!files.every((file,i)=>readPrivate(file)===bytes[i])||
   JSON.stringify(proof())!==JSON.stringify(admission))return {...base,status:'HOLD',reason:'observation_changed'};
  return classifyCommissioning({active,candidate,main,now:new Date(),admission,source,watch,timerActive,watchBinding,report,state,queue});
 }catch{return {...base,status:'HOLD',reason:'physical_preflight_unavailable'};}
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 const a=process.argv.slice(2),names=['--active','--candidate','--main','--not-before','--company-out'];
 const valid=a.length===10&&names.every((n,i)=>a[i*2]===n);
 const automatic=a.length===4&&a[0]==='--candidate'&&a[2]==='--main';
 const result=automatic?observeCurrentCommissioning({candidate:a[1],main:a[3]}):
  valid?observeCommissioning({active:a[1],candidate:a[3],main:a[5],notBefore:a[7],companyOutDir:a[9]}):
  {...base,status:'HOLD',reason:'explicit_owner_inputs_required'};
 console.log(JSON.stringify(result));process.exitCode=result.status==='READONLY_PREFLIGHT_PASSED_REVIEW_REQUIRED'?0:2;
}
