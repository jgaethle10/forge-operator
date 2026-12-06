#!/usr/bin/env node
// Private read-only continuity audit for removed kaidance-public-demand-documents.
// Reconstructs old job identities solely to assess retained private receipts.
// NO browser, network, CRM, outreach, service management, or file writes.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {classifyDocumentRecovery} from './public-demand-recovery-policy.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
const HEX=/^[0-9a-f]{64}$/;
const SOURCE_ORIGINS=new Set(['https://www.susta.org','https://www.yvl.org']);
const FLAGS=['qualified','contact_authorized','execution_authorized','send_performed'];
const CAPTURE_FLAGS=['qualified','contact_authorized','execution_authorized'];
const schema='evercraft.public-demand.legacy-continuity-readonly.v1';

function privateDirectory(dir,allowAbsent=false){
 let st;
 try{st=fs.lstatSync(dir)}catch(e){
  if(allowAbsent&&e?.code==='ENOENT')return false;
  throw Error('HOLD_PRIVATE_DIRECTORY_UNAVAILABLE');
 }
 if(!st.isDirectory()||st.isSymbolicLink()||st.uid!==process.getuid()||(st.mode&0o077))
  throw Error('HOLD_UNSAFE_PRIVATE_DIRECTORY');
 return true;
}
function readBounded(file,maxBytes=2000000){
 let fd;
 try{
  fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|
    (fs.constants.O_NONBLOCK||0));
  const st=fs.fstatSync(fd);
  if(!st.isFile()||st.uid!==process.getuid()||(st.mode&0o077)||st.size>maxBytes)
   throw Error('HOLD_UNSAFE_PRIVATE_FILE');
  return fs.readFileSync(fd);
 }catch(e){
  if(e?.message==='HOLD_UNSAFE_PRIVATE_FILE')throw e;
  throw Error('HOLD_PRIVATE_FILE_UNAVAILABLE');
 }finally{if(fd!==undefined)fs.closeSync(fd)}
}
// Registry files are public source in the SHA-verified installed checkout,
// normally mode 0644. Do NOT impose private receipt mode 0600 on them.
export function readPinnedSourceRegistry(file){
 let fd;
 try{
  fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|
   (fs.constants.O_NONBLOCK||0));
  const st=fs.fstatSync(fd);
  if(!st.isFile()||st.uid!==process.getuid()||st.size>150000)
   throw Error('HOLD_UNSAFE_SOURCE_REGISTRY');
  const value=JSON.parse(fs.readFileSync(fd));
  if(value?.schema!=='evercraft.systemia.resident-supervisor-config.v1'||
     !Array.isArray(value.services)||value.services.length>100)
   throw Error('HOLD_INVALID_SOURCE_REGISTRY');
  return value;
 }catch{
  throw Error('HOLD_SOURCE_REGISTRY_UNREADABLE');
 }finally{if(fd!==undefined)fs.closeSync(fd)}
}
function parse(raw){try{return JSON.parse(raw)}catch{throw Error('HOLD_INVALID_PRIVATE_JSON')}}
function secureUrl(p,source){
 let u,origin;
 try{u=new URL(p);origin=new URL(source).origin}catch{throw Error('HOLD_INVALID_SOURCE_URL')}
 if(!SOURCE_ORIGINS.has(origin)||u.origin!==origin||u.username||u.password||
    u.search||u.hash||!u.pathname.toLowerCase().endsWith('.pdf'))
  throw Error('HOLD_INVALID_SOURCE_URL');
 return u.href;
}
function validFlags(r,keys=FLAGS){return keys.every(k=>r?.[k]===false)}
function classify(r){
 const state=String(r?.state||'');
 if(state.startsWith('hold_'))return 'held_receipts';
 if(state==='commercial_review_required')return 'human_review_receipts';
 return 'other_receipts';
}
// Do not publish raw stage/reason strings from private receipts. Only known
// phases of the historical document runner may enter bounded aggregate counts.
const HOLD_STAGES=['acquisition','extraction','review','triage','unknown'];
function newStageCounts(){return Object.fromEntries(HOLD_STAGES.map(k=>[k,0]))}
function countHeldStage(report,receipt){
 const stage=HOLD_STAGES.includes(receipt?.stage)?receipt.stage:'unknown';
 report[stage]++;
}
function ensureRoot(root,inbox){
 if(typeof root!=='string'||!path.isAbsolute(root)||typeof inbox!=='string'||
    !path.isAbsolute(inbox))throw Error('HOLD_EXPLICIT_ABSOLUTE_PATH_REQUIRED');
 const dir=path.resolve(root),mf=path.resolve(inbox);
 if(mf!==path.join(dir,'document-inbox.json'))throw Error('HOLD_NONCANONICAL_INBOX_PATH');
 privateDirectory(dir);privateDirectory(path.join(dir,'captures'));
 privateDirectory(path.join(dir,'document-cycle-receipts'),true);
 return {dir,mf};
}
export function auditLegacyPublicDemand({root,inbox}={}){
 const {dir,mf}=ensureRoot(root,inbox||path.join(root||'','document-inbox.json'));
 const raw=readBounded(mf,65536),manifest=parse(raw);
 if(manifest?.schema!=='evercraft.public-demand.document-inbox.v1'||
    !Array.isArray(manifest.captures)||manifest.captures.length>20)
  throw Error('HOLD_INVALID_DOCUMENT_INBOX');
 const stats={
  schema,status:'REVIEW_REQUIRED',
  inbox_capture_entries:manifest.captures.length,
  planned_jobs:0,pending_jobs:0,receipt_files_present:0,
  recorded_receipts:0,held_receipts:0,human_review_receipts:0,
  other_receipts:0,
  // Historical runner keeps receipts when the inbox changes and only checks
  // whether the same stable job key exists. A previous inbox SHA is a
  // lineage gap, NOT independently proven file tampering/corruption.
  historical_inbox_lineage_unverified_receipts:0,
  historical_manifest_fingerprints_observed:0,
  historical_held_receipts_unverified:0,
  historical_human_review_receipts_unverified:0,
  historical_other_receipts_unverified:0,
  current_hold_stage_counts:newStageCounts(),
  historical_hold_stage_counts_unverified:newStageCounts(),
  invalid_receipt_bindings:0,source_refresh_receipt_count:0,
  owner_review_required:true,legacy_service_retirement_authorized:false,
  source_refresh_authority_verified:false,private_content_disclosed:false,
  private_files_modified:false,network_performed:false,
  outreach_authorized:false,real_revenue_verified:false
 };
 const inboxHash=sha(raw),jobs=new Set(),historicalHashes=new Set();
 for(const c of manifest.captures){
  if(!HEX.test(c?.key||'')||!HEX.test(c?.sha256||'')||
     !Array.isArray(c.indices)||!c.indices.length||c.indices.length>20||
     c.indices.some(x=>!Number.isInteger(x)||x<0)||new Set(c.indices).size!==c.indices.length)
   throw Error('HOLD_INVALID_CAPTURE_BINDING');
  const parentRaw=readBounded(path.join(dir,'captures',c.key+'.json'));
  if(sha(parentRaw)!==c.sha256)throw Error('HOLD_CAPTURE_HASH_MISMATCH');
  const data=parse(parentRaw)?.capture;
  if(data?.state!=='captured_requires_research'||!validFlags(data,CAPTURE_FLAGS)||
    typeof data.text!=='string'||sha(data.text)!==data.text_sha256||
    !Array.isArray(data.document_pointers))
   throw Error('HOLD_INVALID_CAPTURE_PROVENANCE');
  for(const idx of c.indices){
   if(idx>=data.document_pointers.length)throw Error('HOLD_INVALID_POINTER_INDEX');
   const item=data.document_pointers[idx];
   if(item?.status!=='unverified_document_pointer')throw Error('HOLD_INVALID_POINTER_STATE');
   const job={url:secureUrl(item.url,data.source_url),
    parent_receipt_sha256:c.sha256,parent_source:data.source_url};
   const key=sha(JSON.stringify(job));
   if(jobs.has(key))continue; jobs.add(key);
   stats.planned_jobs++;
   const receipt=path.join(dir,'document-cycle-receipts',key+'.json');
   if(!fs.existsSync(receipt)){stats.pending_jobs++;continue;}
   stats.receipt_files_present++;
   const r=parse(readBounded(receipt));
   // Stable job identity and owner-offline safety flags must match. The
   // historical runner only checks file existence for this stable key;
   // its per-receipt inbox SHA is pinned to the inbox at time of that run.
   if(r?.schema!=='evercraft.public-demand.document-cycle-receipt.v1'||
      r.document_key!==key||r.source_url!==job.url||
      r.parent_receipt_sha256!==c.sha256||
      !HEX.test(r.inbox_sha256||'')||!validFlags(r)){
    stats.invalid_receipt_bindings++;
    continue;
   }
   if(r.inbox_sha256!==inboxHash){
    // The original manifest bytes are not retained or validated here.
    // Treat this as unverified historical binding, NOT certified history.
    stats.historical_inbox_lineage_unverified_receipts++;
    historicalHashes.add(r.inbox_sha256);
    const kind=classify(r);
    if(kind==='held_receipts'){
      stats.historical_held_receipts_unverified++;
      countHeldStage(stats.historical_hold_stage_counts_unverified,r);
    }else if(kind==='human_review_receipts')
      stats.historical_human_review_receipts_unverified++;
    else stats.historical_other_receipts_unverified++;
    continue;
   }
   stats.recorded_receipts++;
   const kind=classify(r);
   stats[kind]++;
   if(kind==='held_receipts')countHeldStage(stats.current_hold_stage_counts,r);
  }
 }
 const refreshed=path.join(dir,'source-refresh-receipts');
 if(privateDirectory(refreshed,true)){
  for(const name of fs.readdirSync(refreshed)){
   if(/^slot-\d{1,14}\.json$/.test(name)){
    const f=path.join(refreshed,name),st=fs.lstatSync(f);
    if(!st.isFile()||st.isSymbolicLink())throw Error('HOLD_UNSAFE_REFRESH_RECEIPT');
    stats.source_refresh_receipt_count++;
    if(stats.source_refresh_receipt_count>100000)throw Error('HOLD_TOO_MANY_REFRESH_RECEIPTS');
   }
  }
 }
 stats.historical_manifest_fingerprints_observed=historicalHashes.size;
 stats.status=stats.invalid_receipt_bindings?'HOLD_INVALID_RECEIPT_PROVENANCE':
  stats.historical_inbox_lineage_unverified_receipts?
   'HOLD_HISTORICAL_INBOX_LINEAGE_UNVERIFIED':
  stats.pending_jobs?'HOLD_PENDING_RESEARCH_JOBS':
  stats.held_receipts?'HOLD_UNRESOLVED_DOCUMENT_HOLDS':
  'HOLD_OWNER_MIGRATION_DECISION';
 // Sanitize and conservatively gate every downstream interpretation:
 // no file-presence claim can certify completed research or auto-retry.
 stats.recovery_policy=classifyDocumentRecovery(stats);
 return stats;
}

// Derive only the two historical, fixed document directory bindings after
// checking the existing active user service, its entrypoint/release, the
// installed registry and the nested supervisor. No private environment read,
// shell, restart, new unit, or private payload disclosure.
// Installed local-organism v2026-11 creates these owner-private paths
// IN PROCESS, inside Compute's Systemia Core serviceEnv. They will not appear
// in the parent organism service's /proc/$pid/environ. Trust only the pinned
// legacy supervisor contract and a verified healthy resident before deriving
// a path. Never print the path itself or infer an alternate directory.
export function deriveAdmittedOwnerWorkspace({stateRoot,registry,health}={}){
 if(typeof stateRoot!=='string'||!path.isAbsolute(stateRoot)||
    registry?.schema!=='evercraft.systemia.resident-supervisor-config.v1'||
    !Array.isArray(registry.services)||
    health?.schema!=='evercraft.systemia.resident-supervisor-health.v1'||
    health.running!==true||!Array.isArray(health.services))
  throw Error('HOLD_OWNER_SUPERVISOR_NOT_VERIFIED');
 const registered=registry.services.filter(s=>
  s?.service_key==='kaidance-public-demand-documents');
 if(registered.length!==1||
    registered[0].mode!=='cycle'||
    registered[0].cadence_seconds!==300||
    registered[0].executable!=='systemia/revenue-desk/public-demand-document-cycle.mjs'||
    registered[0].env_args?.['--root']!=='SYSTEMIA_PUBLIC_DEMAND_RESEARCH_ROOT'||
    registered[0].env_args?.['--inbox']!=='SYSTEMIA_PUBLIC_DEMAND_DOCUMENT_INBOX')
  throw Error('HOLD_OWNER_LEGACY_REGISTRATION_NOT_VERIFIED');
 const service=health.services.filter(s=>s?.service_key==='kaidance-public-demand-documents');
 if(service.length!==1||!['idle','running','failed','held'].includes(service[0].status))
  throw Error('HOLD_OWNER_LEGACY_SERVICE_NOT_ADMITTED');
 const root=path.join(path.resolve(stateRoot),'compute','services',
   'systemia-core','workspace','public-demand-research');
 return {root,inbox:path.join(root,'document-inbox.json')};
}
// A running process may chdir legitimately. The kernel working directory is
// NOT a durable service identity. Instead authenticate a systemd-owned active
// MainPID, the exact ExecStart Node entrypoint, and the installed source SHA.
// Never output process arguments, private paths or the environment.
const EXPECTED_INSTALLED_SHA='12a70de4a149a33ab67169fa4fec2c3f80f87067';
const ORGANISM_ENTRY='systemia/compute/local-organism.mjs';
export function verifyOwnerServiceIdentity({
 expectedInstall,verifiedInstallAlias,processArgv,installedSha
}={}){
 if(typeof expectedInstall!=='string'||!path.isAbsolute(expectedInstall))
  throw Error('HOLD_OWNER_INSTALL_ROOT_UNVERIFIED');
 if(installedSha!==EXPECTED_INSTALLED_SHA)
  throw Error('HOLD_OWNER_SOURCE_REVISION_UNVERIFIED');
 const entry=path.join(expectedInstall,ORGANISM_ENTRY);
 const aliasEntry=typeof verifiedInstallAlias==='string'&&
  path.isAbsolute(verifiedInstallAlias)?
  path.join(verifiedInstallAlias,ORGANISM_ENTRY):null;
 // The installed systemd ExecStart is "node <absolute-entrypoint>".
 // Accept only the resolved repo entrypoint or its separately verified
 // installed path alias. A matching later argv can never grant authority.
 if(!Array.isArray(processArgv)||processArgv.length<2||
    (processArgv[1]!==entry&&processArgv[1]!==aliasEntry))
  throw Error('HOLD_OWNER_PROCESS_ENTRYPOINT_UNVERIFIED');
 return true;
}
function verifiedInstalledSourceSha(install){
 const result=spawnSync('git',['-C',install,'rev-parse','HEAD'],
  {encoding:'utf8',timeout:5000,maxBuffer:4096,
   env:{PATH:'/usr/bin:/bin:/usr/local/bin',HOME:process.env.HOME||''}});
 if(result.error||result.status!==0)return '';
 return String(result.stdout||'').trim();
}
function readOwnerRuntimeBindings(){
 // systemctl reveals only bounded service state, no environment or secrets.
 const r=spawnSync('systemctl',['--user','show','evercraft-local-organism.service',
  '-p','LoadState','-p','ActiveState','-p','MainPID','-p','WorkingDirectory'],
  {encoding:'utf8',timeout:5000,maxBuffer:16384,
   env:{PATH:'/usr/bin:/bin:/usr/local/bin',
    XDG_RUNTIME_DIR:process.env.XDG_RUNTIME_DIR||'/run/user/'+process.getuid(),
    DBUS_SESSION_BUS_ADDRESS:process.env.DBUS_SESSION_BUS_ADDRESS||'',
    HOME:process.env.HOME||''}});
 if(r.error||r.status!==0)throw Error('HOLD_OWNER_SERVICE_NOT_READABLE');
 const fields=new Map(r.stdout.trim().split(/\r?\n/).map(line=>{
  const idx=line.indexOf('=');
  return [line.slice(0,idx),line.slice(idx+1)];
 }));
 const pid=fields.get('MainPID')||'';
 if(fields.get('LoadState')!=='loaded'||fields.get('ActiveState')!=='active'||
    !/^[0-9]{1,8}$/.test(pid)||+pid<=1)
  throw Error('HOLD_OWNER_SERVICE_NOT_RUNNING');
 const install=path.join(os.homedir(),'.local','share','evercraft','forge-operator');
 // Inspect only the PID that systemd identifies as its live main process.
 // Deliberately do not require /proc/PID/cwd: it can change after startup.
 let processArgv,expectedInstall;
 try{
  expectedInstall=fs.realpathSync(install);
  const raw=fs.readFileSync('/proc/'+pid+'/cmdline');
  if(raw.length>65536)throw Error('command_line_oversized');
  processArgv=raw.toString('utf8').split('\0').filter(Boolean);
 }catch{throw Error('HOLD_OWNER_PROCESS_IDENTITY_UNREADABLE')}
 verifyOwnerServiceIdentity({
  expectedInstall,verifiedInstallAlias:install,processArgv,
  installedSha:verifiedInstalledSourceSha(install)
 });
 const stateRoot=path.join(os.homedir(),'.local','state','evercraft','organism');
 const registry=readPinnedSourceRegistry(path.join(install,'systemia/core/resident-services.json'));
 const health=parse(readBounded(path.join(stateRoot,'compute','services',
   'systemia-core','supervisor','health.json'),1000000));
 return deriveAdmittedOwnerWorkspace({stateRoot,registry,health});
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2);
 if(!((args.length===2&&args[0]==='--root')||
    (args.length===1&&args[0]==='--owner-runtime'))){
  console.error(JSON.stringify({schema,status:'HOLD_USAGE',
   hint:'node legacy-public-demand-readonly.mjs --owner-runtime OR --root ABSOLUTE_OWNER_PRIVATE_RESEARCH_ROOT'}));
  process.exitCode=2;
 }else{
  try{
   const binding=args[0]==='--owner-runtime'?
    readOwnerRuntimeBindings():{root:args[1]};
   const report=auditLegacyPublicDemand(binding);
   report.binding_source=args[0]==='--owner-runtime'?
    'verified_nested_systemia_workspace':'explicit_owner_root';
   console.log(JSON.stringify(report,null,2));
  }catch(e){
   // Error codes only: NEVER print private file content, path or URL.
   console.error(JSON.stringify({schema,status:e.message.startsWith('HOLD_')?
    e.message:'HOLD_PRIVATE_AUDIT_FAILED',
    private_content_disclosed:false,private_files_modified:false,
    network_performed:false}));
   process.exitCode=3;
  }
 }
}
