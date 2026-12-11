// One owner-enrolled custody cycle, invoked only by the existing company heartbeat.
// No service installation, execution admission, payload processing, or publication.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {evaluateWingResidentConfig} from './install-resident.mjs';
import {pollWingInbox} from './client.mjs';
import {runSyntheticResearchReturn} from './research-synthetic-return.mjs';
const roles=new Set(['systemia-research','nextgen-research']);
const schema='evercraft.kaidance.research-courier-custody.v1';
const status=(s,extra={})=>({schema,status:s,received:0,...extra,execution_authorized:false,publication_authorized:false});
function privateDir(p){
 const s=fs.lstatSync(p);
 if(!s.isDirectory()||s.uid!==process.getuid()||(s.mode&0o077)||fs.realpathSync(p)!==p)throw Error('private_directory_required');
}
function privateFile(p,max=16384){
 if(typeof p!=='string'||!path.isAbsolute(p))throw Error('private_file_required');
 const s=fs.lstatSync(p);
 if(!s.isFile()||s.uid!==process.getuid()||(s.mode&0o077)||s.nlink!==1||s.size>max||fs.realpathSync(p)!==p)throw Error('private_file_required');
 return s;
}
function writeExclusive(p,record){
 const fd=fs.openSync(p,'wx',0o600);
 try{fs.writeFileSync(fd,JSON.stringify(record)+'\n');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
}
function syncDir(p){const fd=fs.openSync(p,'r');try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}
function atomicStatus(p,record){
 const tmp=p+'.'+crypto.randomBytes(8).toString('hex')+'.tmp';
 try{writeExclusive(tmp,record);fs.renameSync(tmp,p);syncDir(path.dirname(p));}
 finally{fs.rmSync(tmp,{force:true});}
}
function capacity(root){
 let count=0,bytes=0;
 function walk(p,depth){
  if(depth>2)throw Error('custody_depth');
  const entries=fs.opendirSync(p);
  try{for(let entry;(entry=entries.readSync());){
   if(++count>2048)throw Error('custody_entries');
   const child=path.join(p,entry.name),s=fs.lstatSync(child);
   if(s.uid!==process.getuid()||(s.mode&0o077))throw Error('custody_privacy');
   if(s.isDirectory())walk(child,depth+1);
   else if(s.isFile()&&s.nlink===1){bytes+=s.size;if(bytes>32*1024*1024-1024*1024)throw Error('custody_budget');}
   else throw Error('custody_type');
  }}finally{entries.closeSync();}
 }
 walk(root,0);
}
export async function runResearchCourierTick({githubActions=false,companyDuplicate=false,tick,companyOutDir,home=os.userInfo().homedir,poll=pollWingInbox}={}){
 if(githubActions||companyDuplicate||!Number.isSafeInteger(tick)||tick<0)return status('not_admitted');
 if(process.platform!=='linux'||!path.isAbsolute(home)||!path.isAbsolute(companyOutDir||'')||path.basename(companyOutDir)!=='kaidance-company-heartbeat')return status('held_root');
 const configPath=path.join(home,'.config/evercraft/research-courier.json');
 const destinationDir=path.join(home,'.local/share/evercraft/research-courier/custody');
 let cfg;
 try{
  privateFile(configPath);
  cfg=JSON.parse(fs.readFileSync(configPath,'utf8'));
  const allowed=['wing','baseUrl','receiveTokenFile','receiverPrivateKeyFile','receiverSigningKeyFile','destinationDir','senderVerifyPublicKeys'];
  if(!roles.has(cfg.wing)||Object.keys(cfg).some(k=>!allowed.includes(k))||cfg.destinationDir!==destinationDir)throw Error('scope');
  privateDir(path.dirname(configPath));privateDir(destinationDir);privateDir(companyOutDir);
  for(const p of [cfg.receiveTokenFile,cfg.receiverPrivateKeyFile,cfg.receiverSigningKeyFile,...Object.values(cfg.senderVerifyPublicKeys||{})])privateFile(p);
  evaluateWingResidentConfig({configPath,wingExpected:cfg.wing});
  capacity(destinationDir);
 }catch(e){return status(e.code==='ENOENT'&&!cfg?'not_admitted':'held_config_or_capacity');}
 const lock=path.join(companyOutDir,'research-courier-cycle.lock');
 const latest=path.join(companyOutDir,'research-courier-status.json');
 let claimed=false,terminal=false;
 try{
  // A crash after the claim intentionally holds until owner reconciliation.
  // It cannot trigger a second concurrent or same-tick network attempt.
  writeExclusive(lock,{schema,tick,phase:'claimed'});claimed=true;syncDir(companyOutDir);
  let previous;
  try{privateFile(latest);previous=JSON.parse(fs.readFileSync(latest,'utf8'));}
  catch(e){if(e.code!=='ENOENT')throw e;}
  if(previous&&(previous.schema!==schema||!Number.isSafeInteger(previous.tick)||previous.execution_authorized!==false||previous.publication_authorized!==false))throw Error('invalid_status');
  if(previous&&tick<=previous.tick){terminal=true;return status('duplicate_or_clock_rollback');}
  let result;
  try{
   const pulled=await poll({baseUrl:cfg.baseUrl,tokenFile:cfg.receiveTokenFile,wing:cfg.wing,destinationDir,
    receiverPrivateKeyFile:cfg.receiverPrivateKeyFile,receiverSigningKeyFile:cfg.receiverSigningKeyFile,senderVerifyPublicKeys:cfg.senderVerifyPublicKeys});
   if(pulled?.schema!=='evercraft.wing-courier.poll.v1'||pulled.wing!==cfg.wing||!Array.isArray(pulled.results)||pulled.results.length>1||
      pulled.systemiaAdmitted!==false||pulled.customerDeliveryAuthorized!==false||
      !Number.isInteger(pulled.received)||pulled.received<0||pulled.received>1||
      pulled.received!==pulled.results.filter(r=>r.state==='RECEIVED_VERIFIED_AND_ACK_REPORTED').length)throw Error('invalid_poll_result');
   result=status(pulled.received===1?'custody_ack_reported':pulled.results.length?'held_package':'idle',{received:pulled.received});
  }catch{result=status('held_transport');}
  if(['idle','custody_ack_reported'].includes(result.status)){
   const returned=await runSyntheticResearchReturn({home,cfg});
   if(returned.status!=='not_admitted')result={...result,synthetic_return:returned};
  }
  atomicStatus(latest,{...result,tick});terminal=true;
  return result;
 }catch{return status('held_cycle_state');}
 finally{
  if(claimed&&terminal){try{fs.unlinkSync(lock);syncDir(companyOutDir);}catch{/* retain fail-closed state */}}
 }
}
