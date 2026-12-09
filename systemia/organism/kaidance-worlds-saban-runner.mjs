#!/usr/bin/env node
// Run a single source-bound local Saban assignment through Systemia's
// persistent goal dispatcher. No GitHub writes, deployment or paid effects.
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {runKaidanceWorldsSabanReview} from './kaidance-worlds-saban-review.mjs';
import {runKaidanceSourceRepairCandidate} from './kaidance-source-patch-candidate.mjs';
import {runBecomingWorldsContinuity} from './kaidance-becoming-worlds-continuity.mjs';
const repo=fileURLToPath(new URL('../../',import.meta.url));
function arg(name){const index=process.argv.indexOf(name);return index<0?'':process.argv[index+1]||'';}
const out=arg('--out')||process.env.SYSTEMIA_KAIDANCE_SABAN_WORLD_REVIEW_OUT_DIR||
 path.join(repo,'artifacts/kaidance-worlds-saban-review');
runKaidanceWorldsSabanReview({outDir:path.resolve(out)}).then(({report})=>{
 const root=path.resolve(out);
 let candidate=null;
 if(report.local_readonly_completed){
  // Chain into the SAME owned resident cycle after the Saban receipt has
  // actually been persisted. No independent scheduler, writer, or new grant.
  candidate=runKaidanceSourceRepairCandidate({
   root:repo,
   outDir:path.join(path.dirname(root),'kaidance-source-candidate'),
   reviewFile:path.join(root,'latest.json')
  }).report;
 }
 // Optional child of this SAME existing Systemia Worlds/Saban 300s cycle.
 // Never provision a new scheduler, write source, invoke a model, or touch the live organism.
 const admitted=process.env.SYSTEMIA_BECOMING_CONTINUITY_ENABLED==='true';
 let becoming={status:admitted?'held_parent_review_not_complete':'not_admitted',executed:false};
 if(admitted&&report.local_readonly_completed){
  const sourceDir=process.env.SYSTEMIA_BECOMING_STAGE_SOURCE_DIR||'';
  const expectedCommit=process.env.SYSTEMIA_BECOMING_STAGE_COMMIT||'';
  if(!sourceDir||!expectedCommit)becoming={status:'held_missing_pinned_stage',executed:false};
  else {
   try {
    const cycle=runBecomingWorldsContinuity({
     sourceDir,expectedCommit,
     outDir:path.join(path.dirname(root),'kaidance-becoming-worlds-continuity')
    });
    becoming={status:cycle.duplicate?'duplicate':cycle.report.status,
     proof_key:cycle.report?.proof_key||null,
     held_reason:cycle.report?.hold_reason||null,
     executed:cycle.executed===true,
     actual_code_changes:0};
   }catch(error){
    becoming={status:'held_continuity_error',executed:false,
     held_reason:String(error?.message||error).slice(0,100),actual_code_changes:0};
   }
  }
 }
 console.log(JSON.stringify({schema:'evercraft.kaidance.saban-world-review-run.v1',
  ok:report.local_readonly_completed&&(!candidate||!candidate.state.startsWith('hold_')),
  state:report.state,goal_key:report.goal_key,
  local_registered_assignment_executed:report.actual_assignment_ran_this_cycle,
  new_readonly_review:report.new_verified_source_review_this_cycle,
  source_repair_candidate_state:candidate?.state||'held_pending_review',
  source_repair_red_green_verified:candidate?.red_green_proof===true,
  code_changes_to_main:0,github_pr_created:false,
  remote_worker_launched:false,production_mutations:0,
  becoming_worlds:becoming,new_schedulers_created:0}));
 if(!report.local_readonly_completed||candidate?.state.startsWith('hold_'))process.exitCode=1;
}).catch(error=>{
 console.error(JSON.stringify({schema:'evercraft.kaidance.saban-world-review-run.v1',
  ok:false,reason:String(error?.message||error).slice(0,160),
  provider_effects_approved:false}));
 process.exitCode=1;
});
