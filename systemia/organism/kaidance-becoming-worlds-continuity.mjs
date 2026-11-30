// Existing Systemia/Kaidance Worlds cycle: bounded Becoming QA on a founder-pinned,
// ISOLATED local draft checkout. No timer, model provider, code writes or deployments.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';

export const BECOMING_SCHEMA='evercraft.kaidance.becoming-worlds-continuity.v1';
const STATE_SCHEMA='evercraft.kaidance.becoming-worlds-continuity-state.v1';
const MISSION='evercraft-becoming-worlds-lifetime-development';
const PREFIX='public/art-of-becoming/';
const SOURCE=Object.freeze([
 'engine.mjs','world-engine.mjs','walk-engine.mjs','facility-interiors.mjs',
 'campus-walk.mjs','campus-walk.html','worlds.html','worlds-bridge.mjs'
].map(p=>PREFIX+p));
export const BECOMING_PROOFS=Object.freeze([
 {key:'lifetime-world-ownership',test:'tests/art-of-becoming-worlds.test.mjs',
  next:'Protect 10-year facility ownership, upgrade persistence and never-reset semantics'},
 {key:'walkable-world-geometry',test:'tests/art-of-becoming-walk.test.mjs',
  next:'Improve walkable campus geometry and accessible mobile navigation'},
 {key:'interior-world-experience',test:'tests/art-of-becoming-interiors.test.mjs',
  next:'Improve distinct facility interiors, entrance flows and physical collision'},
 {key:'private-habit-progress',test:'tests/art-of-becoming.test.mjs',
  next:'Protect private reflection data, backups and difficult-day preservation'}
]);
const HASH=x=>'sha256:'+createHash('sha256').update(x).digest('hex');
const PIN=/^[a-f0-9]{40}$/;
function safeFile(root,rel){
 if(!/^(?:public\/art-of-becoming|tests)\/[a-z0-9./-]+$/.test(rel)||rel.includes('..')||rel.includes('//'))
  throw Error('becoming_untrusted_source_path');
 const abs=path.join(root,rel);
 const st=fs.lstatSync(abs);
 if(!st.isFile()||st.isSymbolicLink()||st.size>2097152)
  throw Error('becoming_untrusted_source_file');
 return abs;
}
export function becomingSourceFingerprint(root){
 const h=createHash('sha256');
 for(const rel of [...SOURCE,...BECOMING_PROOFS.map(p=>p.test)].sort()){
  h.update(rel+'\0');h.update(fs.readFileSync(safeFile(root,rel)));h.update('\0');
 }
 return 'sha256:'+h.digest('hex');
}
function privateOut(outDir){
 if(typeof outDir!=='string'||!path.isAbsolute(outDir))throw Error('becoming_absolute_private_output_required');
 const dir=path.resolve(outDir);
 if(fs.existsSync(dir)&&fs.lstatSync(dir).isSymbolicLink())throw Error('becoming_symlink_output_refused');
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const st=fs.statSync(dir);
 if(!st.isDirectory()||(st.mode&0o077)!==0)throw Error('becoming_untrusted_output_permissions');
 return dir;
}
function atomic(out,name,data){
 const f=path.join(out,name);
 if(fs.existsSync(f)&&fs.lstatSync(f).isSymbolicLink())throw Error('becoming_output_symlink_refused');
 const temp=f+'.'+process.pid+'.'+randomBytes(5).toString('hex')+'.tmp';
 try{fs.writeFileSync(temp,JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600});
  fs.renameSync(temp,f);fs.chmodSync(f,0o600);}
 finally{if(fs.existsSync(temp))fs.unlinkSync(temp)}
}
function program(spawn,cmd,args,root,timeout=10000){
 const result=spawn(cmd,args,{cwd:root,encoding:'utf8',timeout,maxBuffer:32768,
  env:{PATH:process.env.PATH||'/usr/bin:/bin',HOME:os.homedir(),CI:'true',
   GIT_CONFIG_NOSYSTEM:'1',NODE_OPTIONS:''}});
 return result&&!result.error&&result.status===0?String(result.stdout||'').trim():null;
}
function checkoutProof(root,pin,spawn){
 if(!fs.existsSync(root)||fs.lstatSync(root).isSymbolicLink()||
    !fs.statSync(root).isDirectory())return 'stage_missing_or_unsafe';
 const sha=program(spawn,'git',['rev-parse','HEAD'],root);
 if(sha!==pin)return 'source_pin_not_installed';
 const dirty=program(spawn,'git',['status','--porcelain','--untracked-files=normal'],root);
 if(dirty===null||dirty!=='')return 'stage_dirty_or_unreadable';
 return null;
}
export function runBecomingWorldsContinuity({
 sourceDir,expectedCommit,outDir,now=new Date(),spawn=spawnSync
}={}){
 if(!PIN.test(expectedCommit||''))throw Error('becoming_explicit_source_pin_required');
 if(typeof sourceDir!=='string'||!path.isAbsolute(sourceDir))throw Error('becoming_absolute_stage_required');
 const root=path.resolve(sourceDir),outPath=path.resolve(outDir),at=new Date(now);
 if(!Number.isFinite(+at))throw Error('becoming_bad_clock');
 if(root===outPath||outPath.startsWith(root+path.sep))throw Error('becoming_output_inside_source_refused');
 const out=privateOut(outDir);
 const tick=Math.floor(+at/300000),statePath=path.join(out,'state.json');
 const prior=fs.existsSync(statePath)?JSON.parse(fs.readFileSync(statePath,'utf8')):null;
 if(prior&&(prior.schema!==STATE_SCHEMA||!Number.isInteger(prior.tick)||prior.tick>tick))
  throw Error('becoming_checkpoint_invalid_or_clock_rollback');
 if(prior?.tick===tick)return {duplicate:true,tick,executed:false};

 const currentIndex=Number.isInteger(prior?.cursor)?prior.cursor%BECOMING_PROOFS.length:0;
 const task=BECOMING_PROOFS[currentIndex];
 let status='held',reason=null,fingerprint=null,proofExecuted=false,proofPassed=false;
 reason=checkoutProof(root,expectedCommit,spawn);
 if(!reason){
  try{fingerprint=becomingSourceFingerprint(root);}
  catch{reason='source_not_staged_or_untrusted';}
 }
 if(!reason){
  proofExecuted=true;
  // One bounded, pinned proof per existing company tick: no overcommitting NextGen.
  const result=program(spawn,process.execPath,['--test',task.test],root,30000);
  proofPassed=result!==null;
  if(!proofPassed)reason='source_test_failed';
  else if(checkoutProof(root,expectedCommit,spawn)!==null)reason='source_changed_during_proof';
  else {
   try{if(becomingSourceFingerprint(root)!==fingerprint)reason='source_changed_during_proof';}
   catch{reason='source_changed_during_proof';}
  }
 }
 if(!reason)status='proof_passed';
 const successful=status==='proof_passed',nextCursor=successful?
  (currentIndex+1)%BECOMING_PROOFS.length:currentIndex;
 const proofReceipt=successful?HASH(JSON.stringify({pin:expectedCommit,fingerprint,
  task:task.key,tick,status})):null;
 const state={schema:STATE_SCHEMA,tick,last_observed_at:at.toISOString(),
  source_commit:expectedCommit,source_fingerprint:fingerprint,
  cursor:nextCursor,last_proof:successful?{key:task.key,receipt_ref:proofReceipt}:prior?.last_proof||null,
  held_reason:reason};
 const report={schema:BECOMING_SCHEMA,observed_at:at.toISOString(),
  mission_key:MISSION,tick,heartbeat_seconds:300,
  scheduler:'existing_systemia_worlds_saban_resident_only',active_development_writer:false,
  project:'becoming-worlds',source_kind:'isolated_founder_pinned_pr_checkout',
  source_commit:expectedCommit,source_fingerprint:fingerprint,
  status,hold_reason:reason,proof_key:task.key,proof_executed_this_tick:proofExecuted,
  proof_passed_this_tick:successful,proof_receipt_ref:proofReceipt,
  actual_code_changes:0,generated_world_assets:0,github_pr_created:false,
  model_calls:0,network_usage_not_measured:true,network_isolation_verified:false,
  services_added:0,production_deployed:false,
  next_action:task.next,requires_systemia_code_write_admission:true,
  automatically_improved_source:false};
 const queue={schema:'evercraft.kaidance.becoming-worlds-queue.v1',
  observed_at:at.toISOString(),mission_key:MISSION,
  source_commit:expectedCommit,execution_authorized:false,
  candidates:[{work_key:'becoming:'+task.key,priority:2,source_fingerprint:fingerprint,
   verified_proof_ref:proofReceipt,action:reason?'systemia_reconcile_becoming_stage_or_proof':
    'systemia_review_branch_only_feature_improvement',
   scope:task.next,review_required:true,auto_code_write:false,
   auto_merge:false,auto_deploy:false}]};
 const snapshot={schema:'evercraft.kaidance.mission-snapshot.v1',
  observed_at:at.toISOString(),snapshot_ref:HASH(JSON.stringify({tick,expectedCommit,
   fingerprint,task:task.key,proof:proofReceipt,status})),
  counts:{scanned:1,changed:prior?.source_fingerprint&&prior.source_fingerprint!==fingerprint?1:0,
   admitted:0,held:successful?0:1},
  evidence_refs:[fingerprint,proofReceipt].filter(Boolean)};
 // Durable private receipts are the output. Do not claim source changes from QA.
 for(const [file,obj] of [['state.json',state],['latest.json',report],
  ['queue.json',queue],['mission-snapshot.json',snapshot]])atomic(out,file,obj);
 return {duplicate:false,tick,executed:proofExecuted,report,queue,snapshot};
}
