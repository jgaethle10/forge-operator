// Custody only: an index and matching digest do not authorize execution.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const LIMIT=32*1024*1024, QUOTA=256*1024*1024;
const digest=b=>createHash('sha256').update(b).digest('hex');
const plainName=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$/;
const hex=/^[0-9a-f]{64}$/;
function privateDir(p){
 if(!fs.existsSync(p))fs.mkdirSync(p,{mode:0o700});
 const s=fs.lstatSync(p);
 if(!s.isDirectory()||s.isSymbolicLink()||(s.mode&0o077)!==0||s.uid!==process.getuid())throw Error('unsafe_directory');
}
function readBounded(p,max){
 const s=fs.lstatSync(p);
 if(!s.isFile()||s.isSymbolicLink()||s.size>max)throw Error('unsafe_file');
 return fs.readFileSync(p);
}
export function parseHandoffIndex(b){
 const v=JSON.parse(b.toString('utf8'));
 if(v.schema!=='evercraft.handoff.index.v1'||!Array.isArray(v.files)||v.files.length>32)throw Error('invalid_index');
 const names=new Set();
 for(const x of v.files){
  if(!x||typeof x.name!=='string'||!plainName.test(x.name)||/^handoff-.*\.json$/.test(x.name)||x.name==='handoff-index.json'||
     names.has(x.name)||!hex.test(x.sha256||'')||!Number.isSafeInteger(x.bytes)||x.bytes<1||x.bytes>LIMIT)throw Error('invalid_entry');
  names.add(x.name);
 }
 return v.files;
}
export function runHandoffCustody({remote='',companyOutDir='',duplicate=false,githubActions=false,spawn=spawnSync}={}){
 const result={schema:'evercraft.handoff.custody.v1',status:'not_admitted',execution_authorized:false,publication_authorized:false,files_received:0};
 if(!remote||duplicate||githubActions)return result;
 if(!/^[A-Za-z0-9_-]{1,40}:[A-Za-z0-9 _-]{1,100}$/.test(remote)||
    !path.isAbsolute(companyOutDir)||path.basename(companyOutDir)!=='kaidance-company-heartbeat')return {...result,status:'invalid_binding'};
 const parent=path.dirname(companyOutDir);
 const root=path.join(parent,'nextgen-handoff-custody');
 let work;
 try{
  if(fs.realpathSync(parent)!==parent)throw Error('unsafe_parent');
  privateDir(root);
  const store=path.join(root,'objects');privateDir(store);
  work=fs.mkdtempSync(path.join(root,'stage-'));
  const copy=(name,to,max)=>{
   const r=spawn('rclone',['copyto',remote+'/'+name,to,'--max-transfer',String(max),'--cutoff-mode','hard','--retries','1','--low-level-retries','1','--contimeout','5s','--timeout','20s'],{timeout:45000,stdio:'ignore',killSignal:'SIGKILL'});
   if(r.status!==0||r.error)throw Error('transfer_held');
   fs.chmodSync(to,0o600);
   return readBounded(to,max);
  };
  const done=path.join(root,'completed');privateDir(done);
  const listing=spawn('rclone',['lsf',remote,'--files-only','--max-depth','1','--include','handoff-*.json','--retries','1','--low-level-retries','1','--contimeout','5s','--timeout','20s'],{timeout:30000,encoding:'utf8',maxBuffer:65536,killSignal:'SIGKILL'});
  if(listing.status!==0||listing.error)throw Error('transfer_held');
  const indices=[...new Set(listing.stdout.split(/\r?\n/).filter(n=>/^handoff-[0-9a-f]{64}\.json$/.test(n)))].sort();
  if(indices.length>128)throw Error('quota_hold');
  const name=indices.find(n=>!fs.existsSync(path.join(done,n)));
  if(!name)return {...result,status:'up_to_date',pending:0};
  const index=copy(name,path.join(work,'index'),65536);
  if(digest(index)!==name.slice(8,-5))throw Error('digest_mismatch');
  const entries=parseHandoffIndex(index);
  let used=0;
  const objects=fs.readdirSync(store);
  if(objects.length>2048)throw Error('quota_hold');
  for(const n of objects){
   if(!hex.test(n))throw Error('unsafe_store_entry');
   const s=fs.lstatSync(path.join(store,n));
   if(!s.isFile()||s.isSymbolicLink()||s.size>LIMIT)throw Error('unsafe_store_entry');
   used+=s.size;
  }
  if(used>QUOTA)throw Error('quota_hold');
  let pending=0;
  for(const entry of entries){
   const target=path.join(store,entry.sha256);
   if(fs.existsSync(target)){
    const b=readBounded(target,LIMIT);
    if(b.length!==entry.bytes||digest(b)!==entry.sha256)throw Error('existing_object_mismatch');
    continue;
   }
   pending++;
   if(result.files_received)continue;
   if(used+entry.bytes>QUOTA)throw Error('quota_hold');
   const temp=path.join(work,'payload');
   const b=copy(entry.name,temp,entry.bytes);
   if(b.length!==entry.bytes||digest(b)!==entry.sha256)throw Error('digest_mismatch');
   fs.linkSync(temp,target); // create only; never replace existing custody
   result.files_received=1;
   result.object_sha256=entry.sha256;
   result.bytes=entry.bytes;
  }
  result.status=result.files_received?'custody_verified':'up_to_date';
  result.pending=Math.max(0,pending-result.files_received);
  result.index_sha256=digest(index);
  result.observed_at=new Date().toISOString();
  fs.writeFileSync(path.join(work,'receipt'),JSON.stringify(result,null,2)+'\n',{mode:0o600,flag:'wx'});
  fs.renameSync(path.join(work,'receipt'),path.join(root,'latest.json'));
  if(result.pending===0)fs.writeFileSync(path.join(done,name),'complete\n',{mode:0o600,flag:'wx'});
 }catch(e){result.status='held';result.reason=['unsafe_directory','unsafe_parent','unsafe_store_entry','quota_hold','transfer_held','digest_mismatch','existing_object_mismatch','invalid_index','invalid_entry','unsafe_file'].includes(e.message)?e.message:'local_failure';}
 finally{
  if(work)fs.rmSync(work,{recursive:true,force:true});
 }
 // No payload, filenames, or remote credentials in the company stdout.
 return result;
}
