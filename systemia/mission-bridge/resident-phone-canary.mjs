// Existing heartbeat sub-lane. Fixed read-only canary; GitHub is transport,
 // never an authority source for commands or access to private data.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';

const BASE='https://api.github.com';
const REPO='/repos/jgaethle10/forge-operator';
const INBOX=REPO+'/issues/1332/comments';
const REQUEST='evercraft.phone-bridge.canary-request.v1';
const RESPONSE='evercraft.phone-bridge.canary-receipt.v1';
const POLICY='evercraft.phone-bridge.owner-canary-policy.v1';
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const status=(state)=>({status:state,execution_authorized:false,production_mutations:0});
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('|')===keys.slice().sort().join('|');
const validId=x=>Number.isSafeInteger(x)&&x>0;
const nonce=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
function privateFile(file,max){
 const st=fs.lstatSync(file);
 if(!st.isFile()||st.isSymbolicLink()||fs.realpathSync(file)!==file||
    st.uid!==process.getuid()||(st.mode&0o077)!==0||st.size>max)throw Error('private_file_hold');
 return fs.readFileSync(file,'utf8');
}
function privateDir(dir){
 const st=fs.lstatSync(dir);
 if(!st.isDirectory()||st.isSymbolicLink()||fs.realpathSync(dir)!==dir||
    st.uid!==process.getuid()||(st.mode&0o077)!==0)throw Error('private_dir_hold');
}
function appendPrivate(file,value){
 const fd=fs.openSync(file,'wx',0o600);
 try{fs.writeFileSync(fd,JSON.stringify(value)+'\n');fs.fsyncSync(fd)}
 finally{fs.closeSync(fd)}
 const parent=fs.openSync(path.dirname(file),'r');
 try{fs.fsyncSync(parent)}finally{fs.closeSync(parent)}
}
function readPolicy(home){
 const file=path.join(home,'.config/evercraft/phone-bridge-canary.json');
 const p=JSON.parse(privateFile(file,4096));
 if(!exact(p,['schema','enabled','request_actor_id','receipt_actor_id','node_id','device_fingerprint','token_file','expires_at'])||
    p.schema!==POLICY||p.enabled!==true||!validId(p.request_actor_id)||!validId(p.receipt_actor_id)||
    p.node_id!=='evercraft-node002-nextgen'||!/^sha256:[a-f0-9]{64}$/.test(p.device_fingerprint||'')||
    typeof p.token_file!=='string'||!p.token_file.startsWith(home+'/')||path.resolve(p.token_file)!==p.token_file||
    !Number.isFinite(Date.parse(p.expires_at)))throw Error('policy_hold');
 return p;
}
export function parseCanaryComment(row,{actorId,now}){
 if(!validId(row?.id)||row.user?.id!==actorId||
    row.created_at!==row.updated_at||typeof row.body!=='string'||row.body.length>1024)return null;
 const created=Date.parse(row.created_at);
 if(!Number.isFinite(created)||created>now||now-created>15*60*1000)return null;
 let value;
 try{value=JSON.parse(row.body)}catch{return null}
 if(!exact(value,['schema','operation','nonce'])||value.schema!==REQUEST||
    value.operation!=='resident-heartbeat-canary'||!nonce(value.nonce))return null;
 return {comment_id:row.id,nonce:value.nonce,request_sha256:sha(value)};
}
async function boundedJson(r,max=2*1024*1024){
 if(!r.body)throw Error('empty_response');
 const reader=r.body.getReader();let size=0;const chunks=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;
 size+=value.length;if(size>max)throw Error('response_limit');chunks.push(value);}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
 finally{await reader.cancel().catch(()=>{})}
}
export async function runResidentPhoneCanary({githubActions=false,companyDuplicate=false,tick,
 companyOutDir,home=os.userInfo().homedir,now=new Date(),fetchImpl=fetch}={}){
 if(githubActions||companyDuplicate||!Number.isSafeInteger(tick)||tick<0)return status('not_admitted');
 let claim;
 try{
  if(process.platform!=='linux'||process.getuid()===0||!path.isAbsolute(home)||!path.isAbsolute(companyOutDir||'')||
     path.basename(companyOutDir)!=='kaidance-company-heartbeat')return status('root_hold');
  const policyFile=path.join(home,'.config/evercraft/phone-bridge-canary.json');
  if(!fs.existsSync(policyFile))return status('not_admitted');
  privateDir(companyOutDir);
  const p=readPolicy(home),at=now.getTime();
  if(!Number.isFinite(at)||Date.parse(p.expires_at)<=at)return status('policy_expired');
  const seed=JSON.parse(privateFile(path.join(home,'.local/state/evercraft/organism/compute/nodeseed-receipt.json'),65536));
  if(seed.node_id!==p.node_id||seed.device_fingerprint!==p.device_fingerprint)return status('device_hold');
  const token=privateFile(p.token_file,4096).trim();
  if(!/^(?:ghp_|ghs_|github_pat_)[A-Za-z0-9_]{20,}$/.test(token))return status('credential_hold');
  const call=async(route,method='GET',body)=>{
   const r=await fetchImpl(BASE+route,{method,redirect:'error',cache:'no-store',
    signal:AbortSignal.timeout(5000),headers:{accept:'application/vnd.github+json',
    'x-github-api-version':'2022-11-28',authorization:'Bearer '+token,
    'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
   if(!r.ok)throw Error('github_request_hold');
   if(r.headers.get('link')?.includes('rel="next"'))throw Error('pagination_hold');
   return boundedJson(r);
  };
  const who=await call('/user');
  if(who.id!==p.receipt_actor_id)return status('credential_actor_hold');
  const comments=await call(INBOX+'?per_page=100&since='+encodeURIComponent(new Date(at-900000).toISOString()));
  if(!Array.isArray(comments)||comments.length>100)return status('inbox_hold');
  const dir=path.join(companyOutDir,'phone-bridge-canary');
  fs.mkdirSync(dir,{mode:0o700,recursive:true});privateDir(dir);
  // Local append-only claims keyed by the request nonce. Uncertain writes are
  // never replayed; a later independent reconciliation is required.
  const eligible=comments.map(row=>parseCanaryComment(row,{actorId:p.request_actor_id,now:at}))
   .filter(Boolean).filter(r=>!fs.existsSync(path.join(dir,r.nonce+'.json')));
  if(eligible.length!==1)return status(eligible.length?'multiple_requests_hold':'no_new_request');
  const r=eligible[0];
  claim=path.join(dir,r.nonce+'.json');
  const body={schema:RESPONSE,nonce:r.nonce,request_comment_id:r.comment_id,
   request_sha256:r.request_sha256,operation:'resident-heartbeat-canary',
   heartbeat_observed:true,heartbeat_tick:tick,local_device_binding_verified:true,
   execution_authorized:false,observed_at:now.toISOString()};
  const receipt={...body,receipt_sha256:sha(body)};
  appendPrivate(claim,{state:'post_started',receipt});
  const message=JSON.stringify(receipt);
  const posted=await call(INBOX,'POST',{body:message});
  if(!validId(posted.id)||posted.user?.id!==p.receipt_actor_id||posted.body!==message)
   return status('receipt_outcome_requires_reconciliation');
  const readback=await call(REPO+'/issues/comments/'+posted.id);
  if(readback.id!==posted.id||readback.user?.id!==p.receipt_actor_id||readback.body!==message)
   return status('receipt_outcome_requires_reconciliation');
  // Separate completion record; never overwrite the pre-POST claim.
  appendPrivate(path.join(dir,r.nonce+'.verified.json'),{
   state:'github_receipt_readback',receipt_comment_id:posted.id,receipt_sha256:receipt.receipt_sha256
  });
  return status('receipt_readback_verified');
 }catch{return status(claim?'receipt_outcome_requires_reconciliation':'canary_held')}
}
