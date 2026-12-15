// Stage a single immutable visual bundle outside the live root, then rename.
// Cooperating writers only. No index rewrite, HTTP serving, publication or witness authorization.
import fs from 'node:fs';
import path from 'node:path';
import {acquireCommercialWriter} from './commercial-writer-authority.mjs';
import {VISUAL_WRITER_LOCK} from './fabric-visual-writer-admission.mjs';
import {inspectVisualCustody} from './fabric-visual-custody-inventory.mjs';
import {visualCustodyFingerprint} from './fabric-visual-recovery.mjs';
import {buildVisualStory,normalizeVisualStory} from '../visual-desk/factory.mjs';
import {buildCommercialCampaign} from '../graphics-command/commercial-renderer.mjs';
import {normalizeCommercialCampaign} from '../graphics-command/commercial-director.mjs';

function syncFile(file,dir=false){
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|(dir?fs.constants.O_DIRECTORY:0));
 try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
}
const exists=file=>{try{fs.lstatSync(file);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}};
const result=(status,extra={})=>({schema:'evercraft.visual-materialization.v1',status,
 publicationAuthority:false,externalSocialPublishPerformed:false,liveIndexRewritten:false,...extra});

export function materializeVisualBundle({stateDir,origin,expectedFingerprint,kind,input,lockOptions={},ownerUid=process.getuid(),
 // Trusted in-process renderer injection for isolated fixture qualification only.
 renderer}={}){
 if(typeof expectedFingerprint!=='string'||!/^[a-f0-9]{64}$/.test(expectedFingerprint))return result('witness_required');
 if(kind!=='story'&&kind!=='campaign')return result('kind_invalid');
 const lease=acquireCommercialWriter({lockPath:VISUAL_WRITER_LOCK,...lockOptions});
 if(!lease.acquired)return result('standby',{authority:lease.state});
 let stage,committed=false,slug,sourceDigest;
 try{
  const before=inspectVisualCustody({stateDir,origin,ownerUid});
  if(!before.ok)return result('custody_rejected');
  if(visualCustodyFingerprint(before,origin)!==expectedFingerprint)return result('witness_mismatch');
  // Initialization of an empty root is a separate, already-admitted operation.
  if(!before.files.some(f=>f.path==='index.html')||!before.files.some(f=>f.path==='index.json'))return result('root_not_initialized');
  const raw=kind==='story'?{...input,publishedAt:input?.publishedAt||new Date().toISOString()}:input;
  const source=kind==='story'?normalizeVisualStory(raw):normalizeCommercialCampaign(raw);
  slug=source.slug;sourceDigest=source.digest;
  if(!/^[a-z0-9-]{1,96}$/.test(slug))return result('slug_invalid');
  const existing=before.bundles.find(b=>b.slug===slug);
  if(existing)return result(existing.kind===kind&&existing.sourceDigest===sourceDigest?'deduped':'slug_conflict',{slug,sourceDigest});
  const parent=path.dirname(stateDir),ps=fs.lstatSync(parent),rs=fs.lstatSync(stateDir);
  if(!ps.isDirectory()||ps.uid!==ownerUid||(ps.mode&0o022)!==0||ps.dev!==rs.dev||fs.realpathSync(parent)!==parent)return result('stage_parent_unsafe');
  stage=fs.mkdtempSync(path.join(parent,'.visual-stage-'));
  fs.chmodSync(stage,0o700);
  fs.writeFileSync(path.join(stage,'index.html'),'staging only',{mode:0o600});
  fs.writeFileSync(path.join(stage,'index.json'),'{}',{mode:0o600});
  (renderer??(kind==='story'?buildVisualStory:buildCommercialCampaign))(raw,{outputRoot:stage,origin});
  const candidate=inspectVisualCustody({stateDir:stage,origin,ownerUid});
  if(!candidate.ok||candidate.bundles.length!==1||candidate.bundles[0].slug!==slug||
     candidate.bundles[0].kind!==kind||candidate.bundles[0].sourceDigest!==sourceDigest)return result('stage_rejected');
  const newFiles=candidate.files.filter(f=>f.path.startsWith(slug+'/'));
  if(before.bundles.length+3>512||before.files.length+newFiles.length>4096||
     before.bytes+newFiles.reduce((n,f)=>n+f.bytes,0)>512*1024*1024)return result('inventory_limit');
  // Flush staged bytes before exposing the bundle name. The root index remains untouched.
  for(const f of newFiles)syncFile(path.join(stage,f.path));
  syncFile(path.join(stage,slug),true);syncFile(stage,true);
  const recheck=inspectVisualCustody({stateDir,origin,ownerUid});
  if(!recheck.ok||visualCustodyFingerprint(recheck,origin)!==expectedFingerprint)return result('custody_changed_before_commit');
  const target=path.join(stateDir,slug);
  if(exists(target))return result('slug_conflict');
  // Same-filesystem directory rename is atomic for cooperating readers/writers.
  // No claim of no-replace protection against a hostile process outside the lease.
  fs.renameSync(path.join(stage,slug),target);
  committed=true;
  syncFile(stateDir,true);syncFile(stage,true);
  const after=inspectVisualCustody({stateDir,origin,ownerUid});
  const expected=new Map([...before.files,...newFiles].map(f=>[f.path,f.sha256+':'+f.bytes]));
  if(!after.ok||after.files.length!==expected.size||
    after.files.some(f=>expected.get(f.path)!==f.sha256+':'+f.bytes))return result('committed_needs_reconciliation',{slug,sourceDigest});
  return result('materialized',{slug,sourceDigest,previousFingerprint:expectedFingerprint,
    candidateFingerprint:visualCustodyFingerprint(after,origin),witnessAuthorizationGranted:false});
 }catch{
  return result(committed?'committed_needs_reconciliation':'materialization_failed',{slug,sourceDigest});
 }finally{
  // Only the private staging directory created by this call is removed.
  try{if(stage)fs.rmSync(stage,{recursive:true,force:true});}finally{lease.release();}
 }
}
