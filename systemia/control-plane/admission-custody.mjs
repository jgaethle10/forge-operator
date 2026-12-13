// Explicit owner-local custody for original control-plane admission bytes.
// No execution, goal creation, roster assertion, new scheduler or admission grant.
import {open,lstat,realpath,link,unlink} from 'node:fs/promises';
import {constants} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import path from 'node:path';
const sha=b=>createHash('sha256').update(b).digest('hex');
const within=(a,b)=>a===b||a.startsWith(b+path.sep);
async function privateDir(p){
 const s=await lstat(p);
 if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==process.getuid()||(s.mode&0o077)||await realpath(p)!==p)
  throw Error('private admission directory required');
}
async function exactRead(file,expected){
 const fd=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const s=await fd.stat();
  if(!s.isFile()||s.uid!==process.getuid()||(s.mode&0o077)||s.nlink!==1||s.size!==expected.length)
   throw Error('unsafe admission custody file');
  const bytes=await fd.readFile();
  if(!bytes.equals(expected))throw Error('admission custody conflict');
 }finally{await fd.close();}
}
export async function preserveOriginalAdmission({authorityRoot,relativeDirectory,originalBytes,repositoryRoot}={}){
 if(typeof process.getuid!=='function'||typeof authorityRoot!=='string'||!path.isAbsolute(authorityRoot)||
    path.resolve(authorityRoot)!==authorityRoot||authorityRoot===path.parse(authorityRoot).root||
    typeof relativeDirectory!=='string'||relativeDirectory.length>120||
    !relativeDirectory.split('/').every(p=>/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,100}$/.test(p))||
    relativeDirectory.split('/')[0]==='kaidance-rd-continuity'||
    !Buffer.isBuffer(originalBytes)||originalBytes.length<1||originalBytes.length>2_000_000||
    typeof repositoryRoot!=='string'||!path.isAbsolute(repositoryRoot))
  throw Error('invalid admission custody inputs');
 const repo=await realpath(repositoryRoot);
 if(within(authorityRoot,repo)||within(repo,authorityRoot))throw Error('admission custody overlaps checkout');
 await privateDir(authorityRoot);
 let dir=authorityRoot;
 for(const part of relativeDirectory.split('/')){dir=path.join(dir,part);await privateDir(dir);}
 // Never reserialize historical input: the digest is of the supplied bytes.
 const bytes=Buffer.from(originalBytes),p=JSON.parse(bytes.toString('utf8')),r=p?.receipt;
 if(p?.schema!=='evercraft.systemia.control-plane-plan.v1'||
    r?.schema!=='evercraft.systemia.mission-admission-receipt.v1'||
    r.authority!=='systemia-organism'||r.execution_authority_granted!==false||
    r.inbound_content_grants_execution_authority!==false||
    typeof r.admitted!=='boolean'||typeof r.mission_key!=='string'||!r.mission_key||
    p.goal?.schema!=='evercraft.goal.state.v1'||p.goal.mission_key!==r.mission_key||
    typeof p.goal.goal_key!=='string'||!p.goal.goal_key||
    !Array.isArray(p.goal.tasks)||!Array.isArray(p.dispatch)||
    p.goal.tasks.length!==r.task_count||p.dispatch.length!==r.dispatch_count||
    p.dispatch.some(x=>x.mission_authority!=='systemia-organism'||x.execution_authority_granted!==false))
  throw Error('invalid original admission envelope');
 const {receipt_hash,...body}=r;
 if(receipt_hash!==sha(JSON.stringify(body)).slice(0,12))throw Error('invalid admission receipt hash');
 const hash=sha(bytes),name=hash+'.json',target=path.join(dir,name);
 const tmp=path.join(dir,'.admission-'+randomBytes(16).toString('hex'));
 const fd=await open(tmp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
 let created=false;
 try{
  try{await fd.writeFile(bytes);await fd.sync();}finally{await fd.close();}
  try{await link(tmp,target);created=true;}catch(e){if(e.code!=='EEXIST')throw e;}
 }finally{await unlink(tmp);}
 await exactRead(target,bytes);
 const parent=await open(dir,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
 try{await parent.sync();}finally{await parent.close();}
 return {schema:'evercraft.systemia.original-admission-custody.v1',mission_key:r.mission_key,
  goal_key:p.goal.goal_key,admission_relpath:relativeDirectory+'/'+name,admission_sha256:hash,
  created,admitted:r.admitted,original_bytes_preserved:true,goal_binding_verified:false,
  execution_authorized:false,coverage_verified:false};
}
