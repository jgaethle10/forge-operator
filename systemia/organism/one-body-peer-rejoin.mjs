// Read-only peer rejoin review. Owner-exported observations are not node identity
// attestations, deployment receipts or execution grants. No network or new scheduler.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {inspectOwnedSourceDrift} from './one-body-advancement.mjs';
import {makeFinding} from './portfolio-sentinel.mjs';
const KEY=/^[a-z0-9][a-z0-9-]{0,79}$/;
const SHA=/^[a-f0-9]{40}$/;
const SCHEMA='evercraft.one-body.peer-source-observation.v1';
const git=(root,args)=>execFileSync('git',['--no-optional-locks','-C',root,...args],{encoding:'utf8',timeout:15000,maxBuffer:4*1024*1024,stdio:['ignore','pipe','pipe']}).trim();
export function capturePeerSource({root,node,now=new Date()}={}){
 if(!KEY.test(node||'')||!Number.isFinite(+now))throw Error('peer_observation_input_invalid');
 const revision=git(root,['rev-parse','--verify','HEAD^{commit}']);
 if(!SHA.test(revision))throw Error('peer_revision_invalid');
 const status=git(root,['status','--porcelain','--untracked-files=normal']);
 if(git(root,['rev-parse','HEAD'])!==revision)throw Error('peer_source_changed');
 return {schema:SCHEMA,node,revision,observed_at:now.toISOString(),
   worktree_clean:status.length===0,shallow:git(root,['rev-parse','--is-shallow-repository'])!=='false',
   evidence_state:'owner_local_readback',identity_attested:false,live_deployment_verified:false};
}
function validateObservation(row,now){
 const age=+now-Date.parse(row?.observed_at);
 return row?.schema===SCHEMA&&KEY.test(row.node||'')&&SHA.test(row.revision||'')&&
  Number.isFinite(age)&&age>=0&&age<=900000&&typeof row.worktree_clean==='boolean'&&
  typeof row.shallow==='boolean'&&row.evidence_state==='owner_local_readback'&&
  row.identity_attested===false&&row.live_deployment_verified===false;
}
export function reviewPeerRejoin({root,node,peer,now=new Date()}={}){
 const result={schema:'evercraft.one-body.peer-rejoin-review.v1',status:'held',
  local_ahead:null,peer_ahead:null,source_parity:false,
  peer_identity_attested:false,live_deployment_verified:false,execution_authority:false,
  production_mutation:false,findings:[]};
 try{
  const local=capturePeerSource({root,node,now});
  if(!validateObservation(peer,now)||peer.node===local.node){
   result.status='peer_observation_stale_missing_or_invalid';
  }else if(!local.worktree_clean||!peer.worktree_clean){
   result.status='preserve_uncommitted_work';
  }else if(local.revision===peer.revision){
   result.status='reported_source_parity';
   result.source_parity=true;
  }else if(local.shallow||peer.shallow){
   result.status='peer_ancestry_unverified';
  }else{
   const drift=inspectOwnedSourceDrift({root,upstreamRevision:peer.revision});
   result.local_ahead=drift.local_ahead;result.peer_ahead=drift.upstream_ahead;
   result.status=({diverged:'diverged_preserve_both',local_ahead_review:'local_advancement_review',
    upstream_ahead:'peer_advancement_review',ancestry_unverified:'peer_ancestry_unverified'})[drift.status]||'peer_review_held';
  }
 }catch{result.status='local_readback_unverified'}
 // A same-source report is never a reason to clear live health or adoption holds.
 result.findings.push(makeFinding({code:'one_body_peer_rejoin_review',subject:'owned-peer-reconciliation',
  severity:result.source_parity?'medium':'high',detail:'Peer rejoin: '+result.status+
    '. Preserve independent work; require authorized identity, release and live receipt checks before adoption.',
  repair_mode:'human_review',human_gate_required:true}));
 return result;
}
export function inspectPeerRejoinInput({root,outDir,node,now=new Date()}={}){
 if(!KEY.test(node||''))return {status:'not_configured',findings:[],live_deployment_verified:false};
 let peer=null,fd;
 try{
   const dir=fs.realpathSync(outDir),repo=fs.realpathSync(root),s=fs.lstatSync(outDir);
   if(dir!==path.resolve(outDir)||!s.isDirectory()||s.isSymbolicLink()||(s.mode&0o077)||
      s.uid!==process.getuid()||dir===repo||dir.startsWith(repo+path.sep))throw Error('private_owner_output_required');
   fd=fs.openSync(path.join(dir,'peer-source-observation.json'),fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
   const st=fs.fstatSync(fd);
   if(!st.isFile()||st.uid!==process.getuid()||(st.mode&0o077)||st.size>4096)throw Error('peer_input_invalid');
   const buf=Buffer.alloc(st.size+1);
   const n=fs.readSync(fd,buf,0,buf.length,0);
   if(n!==st.size)throw Error('peer_input_changed');
   peer=JSON.parse(buf.subarray(0,n).toString('utf8'));
 }catch{}finally{if(fd!==undefined)fs.closeSync(fd)}
 return reviewPeerRejoin({root,node,peer,now});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 try{
  if(process.argv.length!==4)throw Error('usage: one-body-peer-rejoin.mjs REPO_ROOT NODE_ID');
  console.log(JSON.stringify(capturePeerSource({root:path.resolve(process.argv[2]),node:process.argv[3]})));
 }catch{console.error('PEER_SOURCE_READBACK_HELD');process.exitCode=1}
}
