// Read-only archive sub-lane of the existing Kaidance company clock.
// No new service, grant, scheduler, send path or contact clearance.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {desktopClient,readPrivateJson,refreshBinding} from './owned-gmail-binding.mjs';
import {collectOwnedGmailArchiveSlice} from './owned-gmail-import.mjs';
import {verifySource} from './owned-draft-review-runner.mjs';
import {fileURLToPath} from 'node:url';
const schema='evercraft.systemia.gmail-archive-heartbeat.v1';
const here=path.dirname(fileURLToPath(import.meta.url));
const idle=status=>({schema,status,provider_requests:0,send_authority:false,coverage_verified:false,provider_send_performed:false});
function ownedDir(dir){
 const s=fs.lstatSync(dir);
 if(!path.isAbsolute(dir)||fs.realpathSync(dir)!==dir||!s.isDirectory()||
  s.uid!==process.getuid()||(s.mode&0o077))throw Error('gmail_archive_heartbeat_directory_hold');
}
function read(file){
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{const s=fs.fstatSync(fd);if(!s.isFile()||s.uid!==process.getuid()||s.nlink!==1||
  (s.mode&0o077)||s.size>32768)throw Error('gmail_archive_heartbeat_receipt_hold');
  return JSON.parse(fs.readFileSync(fd,'utf8'))}finally{fs.closeSync(fd)}
}
function save(file,value){
 const tmp=file+'.'+randomUUID()+'.tmp';
 const fd=fs.openSync(tmp,'wx',0o600);
 try{fs.writeFileSync(fd,JSON.stringify(value));fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
 try{fs.renameSync(tmp,file);const d=fs.openSync(path.dirname(file),'r');try{fs.fsyncSync(d)}finally{fs.closeSync(d)}}
 finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
}
async function ownedCollect({root,checkpointDir}){
 verifySource(here);
 const secrets=path.join(root,'.secrets');
 const client=desktopClient(readPrivateJson(path.join(secrets,'gmail-desktop-client.json')));
 const binding=readPrivateJson(path.join(secrets,'gmail-readonly-binding.json'));
 const accessToken=await refreshBinding({client,binding,expectedMailbox:binding.expected_mailbox});
 const mailboxBindingRef=createHash('sha256').update(JSON.stringify([client.id,binding.expected_mailbox])).digest('hex');
 return collectOwnedGmailArchiveSlice({accessToken,checkpointDir,mailboxBindingRef,scope:'sent',
   maxRequests:50,requestIntervalMs:1500});
}
export async function runGmailArchiveHeartbeat({
 enabled=false,githubActions=false,companyDuplicate=false,tick,now=new Date(),
 root='',home=os.homedir(),hostname=os.hostname(),collect=ownedCollect
}={}){
 if(!enabled||githubActions)return idle('not_admitted');
 if(companyDuplicate)return idle('duplicate_company_tick');
 if(String(hostname).toLowerCase()!=='nextgen')return idle('not_owner_archive_host');
 if(!Number.isSafeInteger(tick)||tick<0||!Number.isFinite(+now)||
  Math.floor(+now/300000)!==tick)return idle('company_tick_invalid');
 const expected=path.join(home,'.local/state/evercraft-revenue-desk');
 if(root!==expected)return idle('archive_root_binding_hold');
 const dir=path.join(root,'gmail-sent-archive-v1'),lock=path.join(dir,'.heartbeat-lock'),
  file=path.join(dir,'heartbeat-receipt.json');
 try{ownedDir(root);ownedDir(dir);fs.mkdirSync(lock,{mode:0o700})}
 catch{return idle('archive_binding_or_lock_hold')}
 try{
  // Never initialize a second archive from this unattended lane.
  if(!fs.existsSync(path.join(dir,'listing.json')))return idle('existing_archive_required');
  const previous=fs.existsSync(file)?read(file):null;
  if(previous){
   if(previous.schema!==schema||!Number.isSafeInteger(previous.tick)||
     !Number.isFinite(Date.parse(previous.at))||
     !['checkpoint_saved','listed_archive_collected','held','attempt_in_progress'].includes(previous.status))
    return idle('archive_receipt_invalid_hold');
   if(previous.tick>tick||Date.parse(previous.at)>+now)return idle('archive_clock_hold');
   if(previous.status==='held'||previous.status==='attempt_in_progress')return idle('operator_review_hold');
   if(previous.status==='listed_archive_collected')return idle('listed_archive_collected');
   if(previous.tick===tick||+now-Date.parse(previous.at)<900000)return idle('archive_cadence_not_due');
  }
  // Persist before any provider call. Crash/uncertain outcome stays held.
  save(file,{schema,tick,at:now.toISOString(),status:'attempt_in_progress',send_authority:false});
  let r;
  try{
   r=await collect({root,checkpointDir:dir});
   if(!r||!['checkpoint_saved','listed_archive_collected','held'].includes(r.state)||
     r.scope!=='sent'||r.checkpoint_saved!==true||r.send_authority!==false||
     r.coverage_verified!==false||r.full_history_confirmed!==false||
     r.provider_send_performed!==false||!Number.isSafeInteger(r.requests_this_slice)||
     r.requests_this_slice<0||r.requests_this_slice>50||
     !Number.isSafeInteger(r.metadata_saved)||!Number.isSafeInteger(r.listed_ids)||
     r.metadata_saved<0||r.metadata_saved>r.listed_ids||
     (r.state==='listed_archive_collected'&&(r.listed_archive_collected!==true||
       r.metadata_saved!==r.listed_ids||r.listing_exhausted!==true)))throw Error('gmail_archive_heartbeat_result_hold');
  }catch(e){
   const held={...idle('held'),tick,at:now.toISOString(),reason:
    /^gmail_[a-z0-9_]+$/.test(e?.message||'')?e.message:'private_operation_hold',
    provider_requests:null};
   save(file,held);return held;
  }
  const receipt={...idle(r.state),tick,at:now.toISOString(),
    reason:/^gmail_[a-z0-9_]+$/.test(r.reason||'')?r.reason:null,
    provider_requests:r.requests_this_slice,listed_ids:r.listed_ids,
    metadata_saved:r.metadata_saved,listing_exhausted:r.listing_exhausted===true,
    checkpoint_saved:true,full_history_confirmed:false,provider_quota_verified:false};
  save(file,receipt);return receipt;
 }catch{return idle('archive_state_hold')}
 finally{fs.rmdirSync(lock)}
}
