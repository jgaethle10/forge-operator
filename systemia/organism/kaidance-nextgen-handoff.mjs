// Owner-opted-in custody only, called by the existing company heartbeat.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash,randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const MAX=32*1024*1024;
const REMOTE='evercraftdrive:Evercraft NextGen Handoff';
const safeName=s=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$/.test(s)&&!s.includes('..')&&!s.endsWith('.sha256');
const privateDir=p=>{
 fs.mkdirSync(p,{recursive:true,mode:0o700});
 const st=fs.lstatSync(p);
 if(!st.isDirectory()||st.isSymbolicLink()||fs.realpathSync(p)!==p||
    (st.mode&0o077)!==0||st.uid!==process.getuid())throw Error('unsafe_private_dir');
};
const digest=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const regular=(p,size)=>{
 const st=fs.lstatSync(p);
 return st.isFile()&&!st.isSymbolicLink()&&st.uid===process.getuid()&&
  (st.mode&0o077)===0&&st.size===size;
};
const state=status=>({status,execution_authorized:false,publication_authorized:false});
function ownerEnabled(home){
 try{
  const p=path.join(home,'.config/evercraft/nextgen-handoff.enabled');
  return regular(p,8)&&fs.realpathSync(p)===p&&fs.readFileSync(p,'utf8')==='enabled\n';
 }catch{return false;}
}
const STATUS_SCHEMA='evercraft.nextgen.handoff-status.v1';
const transportReasons=new Set(['rate_limited','transport_timeout','transport_failed','auth_hold']);
function classifyTransport(r){
 const message=String(r.stderr||'').toLowerCase();
 if(/ratelimitexceeded|rate_limit_exceeded|quota exceeded|userratelimitexceeded|too many requests|\b429\b/.test(message))
  return 'rate_limited';
 if(r.error?.code==='ETIMEDOUT')return 'transport_timeout';
 if(/invalid_grant|invalid credentials|unauthorized|authentication failed|\b401\b/.test(message))
  return 'auth_hold';
 return 'transport_failed';
}
class TransportHold extends Error{
 constructor(reason,phase){super(reason);this.reason=reason;this.phase=phase;}
}
function statusRead(file){
 let st;
 try{st=fs.lstatSync(file)}catch(e){if(e.code==='ENOENT')return null;throw e;}
 if(!regular(file,st.size)||st.size>4096)throw Error('unsafe_status');
 const x=JSON.parse(fs.readFileSync(file,'utf8'));
 if(x.schema!==STATUS_SCHEMA||!Number.isSafeInteger(x.tick)||x.tick<0||
    !Number.isSafeInteger(x.next_tick)||x.next_tick<=x.tick||
    x.next_tick-x.tick>12||!Number.isInteger(x.failure_streak)||x.failure_streak<0||
    x.failure_streak>12||typeof x.status!=='string'||x.execution_authorized!==false)
  throw Error('invalid_status');
 return x;
}
function statusWrite(file,x){
 const tmp=file+'.'+randomBytes(12).toString('hex')+'.tmp';
 try{
  fs.writeFileSync(tmp,JSON.stringify(x)+'\n',{mode:0o600,flag:'wx'});
  fs.renameSync(tmp,file);
 }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
}
export function runNextgenHandoff({enabled,githubActions=false,companyDuplicate=false,
 tick,companyOutDir,home=os.userInfo().homedir,spawn=spawnSync}={}){
 if(githubActions||companyDuplicate||!Number.isSafeInteger(tick)||tick<0||
    !(enabled===undefined?ownerEnabled(home):enabled===true))
  return state('not_admitted');
 try{
  if(process.platform!=='linux'||!path.isAbsolute(companyOutDir||'')||
     path.basename(companyOutDir)!=='kaidance-company-heartbeat')return state('unsafe_company_root');
  const companyStat=fs.lstatSync(companyOutDir);
  if(!companyStat.isDirectory()||companyStat.uid!==process.getuid()||
    (companyStat.mode&0o077)!==0||fs.realpathSync(companyOutDir)!==companyOutDir)
   return state('unsafe_company_root');
  const file=path.join(companyOutDir,'nextgen-handoff-status.json');
  const prior=statusRead(file);
  if(prior&&tick<=prior.tick)return state('duplicate_or_clock_rollback');
  if(prior&&tick<prior.next_tick)return {...state('transport_backoff'),
    last_status:prior.status,next_tick:prior.next_tick};
  // Record an attempt before network access. An interrupted attempt waits
  // at least one subsequent bucket; no in-tick retry or parallel scheduler.
  statusWrite(file,{schema:STATUS_SCHEMA,tick,next_tick:tick+1,
    failure_streak:prior?.failure_streak||0,...state('attempt_started')});
  const result=runCustody({tick,home,spawn});
  const failed=transportReasons.has(result.status);
  const streak=failed?Math.min(12,(prior?.failure_streak||0)+1):0;
  const delay=failed?Math.min(12,(result.status==='rate_limited'?3:2)*2**(streak-1)):1;
  const record={schema:STATUS_SCHEMA,tick,next_tick:tick+delay,
    failure_streak:streak,...result};
  statusWrite(file,record);
  return result;
 }catch{return state('held_status_or_root_error');}
}
function runCustody({tick,home,spawn}){
 let stage;
 try{
  const root=path.join(home,'.local/share/evercraft/handoff/verified');
  privateDir(root);
  // Bounded local custody; no automatic eviction of evidence.
  let used=0,items=0;
  function account(p,depth=0){
   if(depth>2)throw Error('custody_depth_hold');
   for(const n of fs.readdirSync(p)){
    if(++items>4096)throw Error('custody_inventory_hold');
    const child=path.join(p,n),st=fs.lstatSync(child);
    if(st.isSymbolicLink())throw Error('custody_symlink_hold');
    if(st.isDirectory())account(child,depth+1);
    else if(st.isFile())used+=st.size;
    else throw Error('custody_type_hold');
   }
  }
  account(root);
  if(used>1024*1024*1024-MAX-4096)return state('custody_quota_hold');
  const call=(args,timeout,buffer=256*1024)=>{
   const r=spawn('/usr/bin/rclone',[...args,'--retries','1','--low-level-retries','1',
    '--contimeout','5s','--timeout','10s'],{encoding:'utf8',timeout,maxBuffer:buffer,
     stdio:['ignore','pipe','pipe'],env:{HOME:home,PATH:'/usr/bin:/bin',LANG:'C'}});
   if(r.error||r.status!==0)throw new TransportHold(classifyTransport(r),args[0]);
   return r.stdout;
  };
  const entries=JSON.parse(call(['lsjson',REMOTE,'--files-only','--no-modtime','--no-mimetype'],12000));
  if(!Array.isArray(entries)||entries.length>256)return state('listing_budget_hold');
  const counts=new Map();
  for(const e of entries)counts.set(e.Name,(counts.get(e.Name)||0)+1);
  const eligible=entries.filter(e=>e&&typeof e.Name==='string'&&e.Name.endsWith('.sha256')&&
   safeName(e.Name.slice(0,-7))&&counts.get(e.Name)===1&&Number.isInteger(e.Size)&&e.Size>0&&e.Size<=256)
   .map(e=>({side:e.Name,name:e.Name.slice(0,-7)}))
   .filter(e=>counts.get(e.name)===1)
   .map(e=>({...e,size:entries.find(x=>x.Name===e.name).Size}))
   .filter(e=>Number.isInteger(e.size)&&e.size>0&&e.size<=MAX)
   .sort((a,b)=>a.name.localeCompare(b.name,'en'));
  if(!eligible.length)return state('no_eligible_pairs');
  const {side,name,size}=eligible[tick%eligible.length];
  const raw=call(['cat',REMOTE+'/'+side],10000,1024);
  // Checksum authenticates neither author nor execution authority. Never execute.
  const m=/^([a-f0-9]{64}) [ *]([^\r\n]+)\r?\n?$/.exec(raw);
  if(!m||m[2]!==name)return state('invalid_sidecar');
  const hash=m[1],dir=path.join(root,hash),dest=path.join(dir,name);
  privateDir(dir);
  const receiptPath=path.join(dir,name+'.custody.json');
  const present=p=>{try{fs.lstatSync(p);return true}catch(e){if(e.code==='ENOENT')return false;throw e}};
  const receipt=()=>({schema:'evercraft.nextgen.handoff-custody.v1',tick,name,sha256:hash,bytes:size,
    status:'verified_against_remote_sidecar',sender_authenticated:false,execution_authorized:false});
  const writeReceipt=()=>{
   if(present(receiptPath)){
    const st=fs.lstatSync(receiptPath);
    if(!regular(receiptPath,st.size)||st.size>4096)throw Error('receipt_hold');
    const old=JSON.parse(fs.readFileSync(receiptPath,'utf8'));
    if(old.schema!=='evercraft.nextgen.handoff-custody.v1'||old.name!==name||old.sha256!==hash||
       old.bytes!==size||old.execution_authorized!==false)throw Error('receipt_hold');
    return;
   }
   const tmp=path.join(stage,'receipt');
   fs.writeFileSync(tmp,JSON.stringify(receipt())+'\n',{mode:0o600,flag:'wx'});
   fs.linkSync(tmp,receiptPath);
  };
  stage=fs.mkdtempSync(path.join(root,'.stage-'));
  if(present(dest)){
   if(!regular(dest,size)||digest(dest)!==hash)return state('existing_content_hold');
   writeReceipt();
   return state('already_verified');
  }
  const tmp=path.join(stage,'payload');
  call(['copyto',REMOTE+'/'+name,tmp,'--max-size','32M','--max-transfer','32M',
   '--cutoff-mode','hard'],25000);
  const st=fs.lstatSync(tmp);
  if(!st.isFile()||st.isSymbolicLink()||st.uid!==process.getuid()||st.size!==size)
   return state('size_or_type_hold');
  fs.chmodSync(tmp,0o600);
  if(!regular(tmp,size)||digest(tmp)!==hash)return state('digest_hold');
  fs.linkSync(tmp,dest);
  writeReceipt();
  return state('received_verified');
 }catch(error){return error instanceof TransportHold?{...state(error.reason),phase:error.phase}:state('held_custody_error')}
 finally{if(stage)fs.rmSync(stage,{recursive:true,force:true});}
}
