// Native delivery of an already reviewed PUBLIC Git-source package to Harbor.
// No source review, publication permission, personal account action, or new timer.
// Only fixed #2348; the separately owner-installed approval binds exact bytes.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
const API='https://api.github.com';
const ISSUE='/repos/jgaethle10/forge-operator/issues/2348/comments';
const SHA=/^[a-f0-9]{64}$/;
const REF=/^[a-f0-9]{40}$/;
const ID=/^(?:GRAVITY-\d{8}-\d{3}|EOD-\d{3,6}-\d{8})$/;
const digest=v=>createHash('sha256').update(v).digest('hex');
const json=v=>JSON.stringify(v)+'\n';
function privateDir(dir){
 const resolved=path.resolve(dir),s=fs.lstatSync(resolved);
 if(fs.realpathSync(resolved)!==resolved||!s.isDirectory()||s.isSymbolicLink()||
   (s.mode&0o077)||s.uid!==process.getuid())throw Error('private_directory_required');
 return resolved;
}
function privateFile(file,max){
 const dir=privateDir(path.dirname(file));
 const target=path.join(dir,path.basename(file));
 const fd=fs.openSync(target,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 try{
  const s=fs.fstatSync(fd);
  if(!s.isFile()||s.uid!==process.getuid()||s.nlink!==1||(s.mode&0o077)||s.size>max)
   throw Error('private_file_required');
  const b=fs.readFileSync(fd);if(b.length>max)throw Error('private_file_over_budget');
  return b;
 }finally{fs.closeSync(fd);}
}
function durableCreate(file,value){
 const fd=fs.openSync(file,'wx',0o600);
 try{fs.writeFileSync(fd,json(value));fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
 const parent=fs.openSync(path.dirname(file),'r');try{fs.fsyncSync(parent);}finally{fs.closeSync(parent);}
}
function replaceReceipt(file,value){
 const temp=file+'.'+randomBytes(8).toString('hex')+'.tmp';
 durableCreate(temp,value);
 fs.renameSync(temp,file);
 const parent=fs.openSync(path.dirname(file),'r');try{fs.fsyncSync(parent);}finally{fs.closeSync(parent);}
}
function validate(a,now){
 const allowed=['schema','package_id','revision','commit','manifest_path','manifest_sha256','approved_at','expires_at','github_actor_id','destination','public_projection_reviewed','delivery_approved'];
 if(!a||typeof a!=='object'||Object.keys(a).some(k=>!allowed.includes(k))||
  a.schema!=='evercraft.harbor.public-package-delivery-approval.v1'||!ID.test(a.package_id||'')||
  !Number.isSafeInteger(a.revision)||a.revision<1||!REF.test(a.commit||'')||!SHA.test(a.manifest_sha256||'')||
  !Number.isSafeInteger(a.github_actor_id)||a.github_actor_id<1||
  a.destination!=='harbor-issue-2348'||a.public_projection_reviewed!==true||a.delivery_approved!==true)
  throw Error('approval_invalid');
 const p=a.manifest_path;
 if(typeof p!=='string'||!/^systemia\/distribution\/harbor\/(?:gravity-[a-z0-9-]+\.json|eod-\d{3,6}-\d{8}\/handoff(?:-v\d+)?\.json)$/.test(p))throw Error('manifest_path_not_admitted');
 const at=Date.parse(now),start=Date.parse(a.approved_at),end=Date.parse(a.expires_at);
 if(!Number.isFinite(at)||!Number.isFinite(start)||!Number.isFinite(end)||start>at||end<=at||end-start>24*3600000)
  throw Error('approval_expired_or_invalid_clock');
 return a;
}
async function body(r,max=1024*1024){
 if(!r.body?.getReader)throw Error('response_stream_required');
 const read=r.body.getReader();let n=0;const chunks=[];
 try{while(true){const v=await read.read();if(v.done)break;n+=v.value.byteLength;if(n>max)throw Error('response_too_large');chunks.push(Buffer.from(v.value));}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));}finally{await read.cancel().catch(()=>{});}
}
export async function deliverApprovedHarborPackage({approvalFile,tokenFile,stateDir,now=new Date().toISOString(),fetchImpl=globalThis.fetch}={}){
 const root=privateDir(stateDir);
 const a=validate(JSON.parse(privateFile(approvalFile,16384).toString('utf8')),now);
 const token=privateFile(tokenFile,4096).toString('utf8').trim();
 if(!token||/\s/.test(token))throw Error('credential_invalid');
 const identity=digest(a.package_id); // revision is NOT a new delivery key.
 const file=path.join(root,'harbor-'+identity+'.json');
 const claim={schema:'evercraft.harbor.native-delivery-receipt.v1',package_id:a.package_id,
  revision:a.revision,commit:a.commit,manifest_sha256:a.manifest_sha256,
  state:'claimed_outcome_unknown',claimed_at:now,comment_id:null,publication_authority:false};
 if(fs.existsSync(file)){
  const prev=JSON.parse(privateFile(file,16384).toString('utf8'));
  return {...prev,replayed:true,delivery_performed:false}; // no blind resend, even a newer revision
 }
 const request=async(url,method='GET',payload=null)=>{
  const r=await fetchImpl(API+url,{method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000),
   headers:{accept:'application/vnd.github+json',authorization:'Bearer '+token,'x-github-api-version':'2022-11-28','user-agent':'Evercraft-Systemia-Harbor/1.0',...(payload?{'content-type':'application/json'}:{})},
   ...(payload?{body:JSON.stringify(payload)}:{})});
  if(!r.ok)throw Error('github_request_failed');
  return body(r);
 };
 // Provider actor and immutable manifest bytes must match owner approval.
 const actor=await request('/user');
 if(actor.id!==a.github_actor_id)throw Error('github_actor_mismatch');
 const manifest=await request('/repos/jgaethle10/forge-operator/contents/'+a.manifest_path+'?ref='+a.commit);
 if(manifest.encoding!=='base64'||typeof manifest.content!=='string'||manifest.content.length>1024*1024)throw Error('manifest_unavailable');
 const bytes=Buffer.from(manifest.content,'base64');
 if(digest(bytes)!==a.manifest_sha256)throw Error('manifest_digest_mismatch');
 const m=JSON.parse(bytes.toString('utf8'));
 if((m.package_id||m.batch_id)!==a.package_id||m.publication_authority!==false||
   (m.package_id&&m.revision!==a.revision)||(!m.package_id&&a.revision!==1))throw Error('manifest_identity_mismatch');
 // Existing GitHub assignments from other writers must be reconciled before
 // claiming. Bound coverage: an incomplete history is a hold, not absence.
 let covered=false;
 for(let page=1;page<=20;page++){
  const rows=await request(ISSUE+'?per_page=100&page='+page);
  if(!Array.isArray(rows))throw Error('issue_history_invalid');
  if(rows.some(r=>typeof r.body==='string'&&r.body.includes(a.package_id))){
   return {...claim,state:'existing_issue_reference_requires_reconciliation',delivery_performed:false};
  }
  if(rows.length<100){covered=true;break;}
 }
 if(!covered)throw Error('issue_history_coverage_incomplete');
 try{durableCreate(file,claim);}catch(e){if(e.code==='EEXIST')return {...claim,state:'existing_claim_requires_reconciliation',delivery_performed:false};throw e;}
 const text='**SYSTEMIA NATIVE ACTION REQUEST | '+a.package_id+'**\n\n'+
  'Pinned reviewed public manifest: https://github.com/jgaethle10/forge-operator/blob/'+a.commit+'/'+a.manifest_path+'\n'+
  'Manifest SHA-256: '+a.manifest_sha256+'\nRevision: '+a.revision+'\n'+
  'Harbor: acknowledge this exact package; verify current scope, source freshness, asset provenance/rights, editorial suitability and duplicate state. Publish only through existing independently authorized company Page routes. Return actual provider receipt or blocker. No personal profile, unreviewed assets, social metrics or internal bookkeeping. This delivery grants no publication authority.';
 try{
  const sent=await request(ISSUE,'POST',{body:text});
  if(!Number.isSafeInteger(sent.id)||sent.id<1)throw Error('missing_comment_id');
  const readback=await request('/repos/jgaethle10/forge-operator/issues/comments/'+sent.id);
  if(readback.id!==sent.id||readback.user?.id!==a.github_actor_id||readback.body!==text)
   throw Error('comment_readback_mismatch');
  const result={...claim,state:'issue_handoff_verified',comment_id:sent.id,verified_at:now,
   harbor_pickup_verified:false,provider_publication_verified:false,delivery_performed:true};
  replaceReceipt(file,result);return result;
 }catch{
  // Any uncertain provider mutation must reconcile; never retry automatically.
  return {...claim,delivery_performed:false};
 }
}
