// Owner-opted-in custody only, called by the existing company heartbeat.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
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
export function runNextgenHandoff({enabled=false,githubActions=false,companyDuplicate=false,
 tick,companyOutDir,home=os.homedir(),spawn=spawnSync}={}){
 if(!enabled||githubActions||companyDuplicate||!Number.isSafeInteger(tick)||tick<0)
  return state('not_admitted');
 let stage;
 try{
  if(process.platform!=='linux'||!path.isAbsolute(companyOutDir||'')||
     path.basename(companyOutDir)!=='kaidance-company-heartbeat')return state('unsafe_company_root');
  const companyStat=fs.lstatSync(companyOutDir);
  if(!companyStat.isDirectory()||companyStat.uid!==process.getuid()||
    (companyStat.mode&0o077)!==0||fs.realpathSync(companyOutDir)!==companyOutDir)
   return state('unsafe_company_root');
  const root=path.join(home,'.local/share/evercraft/handoff/verified');
  privateDir(root);
  const call=(args,timeout,buffer=256*1024)=>{
   const r=spawn('/usr/bin/rclone',[...args,'--retries','1','--low-level-retries','1',
    '--contimeout','5s','--timeout','10s'],{encoding:'utf8',timeout,maxBuffer:buffer,
     stdio:['ignore','pipe','pipe'],env:{HOME:home,PATH:'/usr/bin:/bin',LANG:'C'}});
   if(r.error||r.status!==0)throw Error('transport_hold');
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
 }catch{return state('held_custody_error')}
 finally{if(stage)fs.rmSync(stage,{recursive:true,force:true});}
}
