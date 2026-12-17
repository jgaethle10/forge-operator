// Offline recovery qualification of retained real Visual assets.
// Requires prior offline archive verification against a separately retained digest.
// Uses disposable copies and a disposable kernel lock; never provisions live authority.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {inspectVisualCustody} from './fabric-visual-custody-inventory.mjs';
import {openVisualRecovery,visualCustodyFingerprint} from './fabric-visual-recovery.mjs';

const origin='https://fabric.systemiacommandcenters.com/visuals';
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const sort=files=>files.map(({path,bytes,sha256})=>({path,bytes,sha256})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
const requireThat=(ok,code)=>{if(!ok)throw Error(code);};
function verifyRoot(root,expected){
 const inventory=inspectVisualCustody({stateDir:root,origin});
 requireThat(inventory.ok,'custody_semantics_rejected');
 requireThat(JSON.stringify(sort(inventory.files))===JSON.stringify(sort(expected.files)),'archive_inventory_mismatch');
 requireThat(inventory.bundles.length===2&&inventory.bundles.filter(x=>x.kind==='story').length===1&&inventory.bundles.filter(x=>x.kind==='campaign').length===1,'unexpected_bundle_composition');
 return inventory;
}
function expectedWitness(expected){
 const files=sort(expected.files);
 return sha(JSON.stringify({schema:'evercraft.visual-custody-witness.v1',origin,files}));
}
function main(){
 const [archive,digest]=process.argv.slice(2);
 requireThat(process.argv.length===4&&typeof archive==='string'&&path.isAbsolute(archive)&&fs.realpathSync(archive)===archive&&/^[a-f0-9]{64}$/.test(digest||''),'explicit_verified_archive_required');
 const manifestPath=path.join(archive,'inventory.json');
 const st=fs.lstatSync(manifestPath);
 requireThat(st.isFile()&&st.nlink===1&&st.uid===process.getuid()&&(st.mode&0o077)===0&&st.size<=2*1024*1024,'unsafe_inventory');
 const raw=fs.readFileSync(manifestPath);
 requireThat(sha(raw)===digest,'inventory_digest_mismatch');
 const manifest=JSON.parse(raw);
 requireThat(manifest.schema==='evercraft.visual-preservation-inventory.v1','inventory_schema_invalid');
 const completed=fs.lstatSync(path.join(archive,'COMPLETE.json'));
 requireThat(completed.isFile()&&completed.nlink===1,'completion_marker_required');
 const workspace=fs.mkdtempSync(path.join(os.tmpdir(),'visual-offline-recovery-'));
 try{
  const authority=path.join(workspace,'authority');
  fs.mkdirSync(authority,{mode:0o755});fs.chmodSync(authority,0o755);
  const lockPath=path.join(authority,'visual.lock');
  fs.writeFileSync(lockPath,'',{flag:'wx',mode:0o644});fs.chmodSync(lockPath,0o644);
  const outside=()=>spawnSync('/usr/bin/flock',['-xn','-E','75',lockPath,'/bin/true'],{stdio:'ignore',timeout:5000}).status;
  const results={};
  for(const role of ['standalone','managed']){
   const expected=manifest[role];
   requireThat(Array.isArray(expected?.files)&&expected.files.length===47&&expected.files.every(f=>typeof f.path==='string'&&Number.isSafeInteger(f.bytes)&&f.bytes>=0&&/^[a-f0-9]{64}$/.test(f.sha256))&&expected.files.reduce((a,f)=>a+f.bytes,0)<=32*1024*1024,'unexpected_archive_budget');
   const source=path.join(archive,role);
   const stateDir=path.join(workspace,role);
   const initial=verifyRoot(source,expected);
   const fingerprint=expectedWitness(expected);
   requireThat(visualCustodyFingerprint(initial,origin)===fingerprint,'source_witness_mismatch');
   fs.cpSync(source,stateDir,{recursive:true,errorOnExist:true,force:false,dereference:false});
   fs.chmodSync(stateDir,0o700);
   verifyRoot(stateDir,expected);
   const options={stateDir,origin,expectedFingerprint:fingerprint,lockOptions:{lockPath,ownerUid:process.getuid()}};
   const wrong=openVisualRecovery({...options,expectedFingerprint:'0'.repeat(64)});
   try{requireThat(!wrong.canRecover&&wrong.admission==='witness_mismatch','wrong_witness_admitted');}finally{wrong.close();}
   requireThat(outside()===0,'failed_admission_retained_lock');
   const first=openVisualRecovery(options);
   try{
    requireThat(first.canRecover&&first.authority==='held'&&first.publicationAuthority===false&&first.storageMutated===false,'real_recovery_not_admitted');
    const index=first.readIndex();
    requireThat(index.count===2&&index.stories.every(x=>x.publicationAuthority===false)&&index.stories.filter(x=>x.kind==='evidence_story').length===1&&index.stories.filter(x=>x.kind==='commercial_campaign').length===1,'reconstructed_index_invalid');
    requireThat(outside()===75,'kernel_exclusion_failed');
    const contender=openVisualRecovery(options);
    try{requireThat(!contender.canRecover&&contender.authority==='contended','second_reader_admitted');}finally{contender.close();}
    verifyRoot(stateDir,expected);
   }finally{first.close();}
   requireThat(outside()===0,'recovery_lock_not_released');
   assert.throws(()=>first.readIndex(),/visual_recovery_closed/);
   const successor=openVisualRecovery(options);
   try{requireThat(successor.canRecover&&successor.fingerprint===fingerprint&&successor.readIndex().count===2,'explicit_successor_failed');}finally{successor.close();}
   const final=verifyRoot(stateDir,expected);
   verifyRoot(source,expected);
   results[role]={files:final.files.length,bytes:final.bytes,bundles:final.bundles.length,restored_byte_match:true,recovered_index:true,wrong_witness_denied:true,independent_flock_exclusion:true,explicit_successor_verified:true};
   fs.rmSync(stateDir,{recursive:true,force:true});
  }
  requireThat(sha(fs.readFileSync(manifestPath))===digest,'archive_inventory_changed');
  console.log(JSON.stringify({schema:'evercraft.visual-preserved-recovery-proof.v1',status:'PASS',inventory_digest_matched:true,...results,disposable_restores:true,production_attestation_verified:false,publication_authority:false,live_residents_contacted:false,production_mutations:0,cutover_authorized:false},null,2));
 }finally{fs.rmSync(workspace,{recursive:true,force:true});}
}
try{main();}catch(e){const reason=String(e?.message||'');console.log(JSON.stringify({status:'HOLD',reason:/^[a-z_]+$/.test(reason)?reason:'offline_recovery_proof_failed',production_mutations:0,cutover_authorized:false}));process.exitCode=2;}
