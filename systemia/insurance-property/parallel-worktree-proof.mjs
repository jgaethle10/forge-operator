// Disposable synthetic engineering worktree proof. No actual Evercraft checkout mutation,
// model inference, remote Git operations, generic shell, or live Systemia dispatch.
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {createHash} from "node:crypto";
import {mkdtemp,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {createWorkState} from "../saban/work-state.mjs";
import {runScheduler} from "../saban/scheduler.mjs";

const exec=promisify(execFile);
const hash=x=>createHash("sha256").update(x).digest("hex");
const keys=["area","distance"];
const software="synthetic-engineering-worktree-proof";
const modulePath=k=>k+".mjs";
const modules={area:"export const area=(w,h)=>w*h;\n",distance:"export const feetToMiles=x=>x/5280;\n"};
const tests={area:'import assert from "node:assert/strict";import {area} from "./area.mjs";assert.equal(area(12,10),120);\n',distance:'import assert from "node:assert/strict";import {feetToMiles} from "./distance.mjs";assert.equal(feetToMiles(5280),1);\n'};
async function runWorktreeProof(){
 const temp=await mkdtemp(join(tmpdir(),"evercraft-worktree-proof-"));
 const root=join(temp,"repository"),integration=join(temp,"integration");
 // Empty Git template and isolated Git configuration prevent inheriting local hooks,
 // remotes or credentials. These are trusted fixed fixtures, not an untrusted sandbox.
 const env={PATH:process.env.PATH??"",HOME:temp,GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_GLOBAL:join(temp,"no-global-config"),GIT_TERMINAL_PROMPT:"0",GIT_AUTHOR_NAME:"Evercraft Proof",GIT_AUTHOR_EMAIL:"proof@example.invalid",GIT_COMMITTER_NAME:"Evercraft Proof",GIT_COMMITTER_EMAIL:"proof@example.invalid"};
 const run=(cwd,file,args)=>exec(file,args,{cwd,env,timeout:20000,maxBuffer:256*1024,windowsHide:true});
 const git=(cwd,args)=>run(cwd,"git",args);
 try{
  await git(temp,["init","--template=",root]);
  for(const key of keys){
   await writeFile(join(root,modulePath(key)),"// synthetic starter\n",{mode:0o600});
   await writeFile(join(root,key+".test.mjs"),tests[key],{mode:0o600});
  }
  await git(root,["add","--","area.mjs","distance.mjs","area.test.mjs","distance.test.mjs"]);
  await git(root,["commit","-m","Synthetic engineering baseline"]);
  const revision=(await git(root,["rev-parse","HEAD"])).stdout.trim();
  const worktrees={};
  for(const key of keys){const dir=join(temp,"worker-"+key);await git(root,["worktree","add","--detach",dir,revision]);worktrees[key]=dir;}
  await git(root,["worktree","add","--detach",integration,revision]);
  const assignments=keys.map(key=>({agent_id:"engineer-"+key,role:"fixture_editor",work:{kind:"synthetic_patch",key},idempotency_key:hash(revision+":"+key)}));
  const state=createWorkState({softwareId:software,assignments,leaseSeconds:120,maxAttempts:1});
  const patches=new Map();
  const receipt=await runScheduler({state,physicalWorkers:2,plan:{software_id:software,logical_agents:2,physical_workers:2},contract:{software_id:software},rootDir:root,adapter:{async runAssignment({assignment}){
   const key=assignment?.work?.key;
   if(!keys.includes(key)||assignment.role!=="fixture_editor"||assignment.agent_id!=="engineer-"+key||assignment.idempotency_key!==hash(revision+":"+key))throw Error("assignment_rejected");
   const dir=worktrees[key];
   await writeFile(join(dir,modulePath(key)),modules[key],{mode:0o600});
   const t=await run(dir,process.execPath,["--test",key+".test.mjs"]);
   const changed=(await git(dir,["diff","--name-only"])).stdout.trim();
   if(changed!==modulePath(key))throw Error("scope_changed");
   const patch=(await git(dir,["diff","--binary","--",modulePath(key)])).stdout;
   if(!patch)throw Error("patch_missing");
   patches.set(key,patch);
   return {key,base_revision:revision,changed_file:changed,patch_sha256:hash(patch),test_output_sha256:hash(t.stdout+"\n"+t.stderr),test_exit_code:0};
  }}});
  const results=Object.values(receipt.state.jobs).map(j=>({state:j.state,worker_id:j.metrics?.worker_id??null,result:j.result}));
  if(results.length!==2||results.some(j=>j.state!=="completed"||j.result?.test_exit_code!==0)||patches.size!==2)throw Error("worker_proof_failed");
  // Independent integration check: patch bytes must match the worker receipts.
  for(const key of keys){
   const patch=patches.get(key),worker=results.find(j=>j.result.key===key);
   if(hash(patch)!==worker.result.patch_sha256)throw Error("patch_hash_mismatch");
   const file=join(temp,key+".patch");
   await writeFile(file,patch,{mode:0o600});
   await git(integration,["apply","--check",file]);
   await git(integration,["apply",file]);
  }
  // Replaying an already applied patch must fail rather than silently apply twice.
  let replayRejected=false;
  try{await git(integration,["apply","--check",join(temp,"area.patch")]);}catch(e){if(Number.isInteger(e?.code)&&e.code!==0)replayRejected=true;else throw e;}
  if(!replayRejected)throw Error("duplicate_patch_not_rejected");
  const integrationTest=await run(integration,process.execPath,["--test","area.test.mjs","distance.test.mjs"]);
  const integrated=(await git(integration,["diff","--name-only"])).stdout.trim().split("\n").sort();
  if(JSON.stringify(integrated)!==JSON.stringify(["area.mjs","distance.mjs"]))throw Error("integration_scope_mismatch");
  const originalUnchanged=(await git(root,["status","--porcelain","--untracked-files=all"])).stdout.trim()===""&&(await git(root,["rev-parse","HEAD"])).stdout.trim()===revision;
  if(!originalUnchanged)throw Error("base_mutation");
  return {schema:"evercraft.saban.synthetic-worktree-proof.v1",base_revision:revision,logical_assignments:2,physical_workers:2,results,integrated_files:integrated,integration_exit_code:0,integration_output_sha256:hash(integrationTest.stdout+"\n"+integrationTest.stderr),original_unchanged:originalUnchanged,duplicate_patch_rejected:replayRejected,passed:true,model_inference:false,live_agent_dispatch:false,remote_operations:false,production_mutation:false};
 }finally{await rm(temp,{recursive:true,force:true});}
}
export {runWorktreeProof};
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{console.log(JSON.stringify(await runWorktreeProof(),null,2));}catch{console.error("Synthetic engineering worktree proof failed.");process.exitCode=1;}
}
