// Explicit local engineering proof. Reuses Saban's scheduler, never a remote shell.
// Run only on an operator-reviewed trusted checkout under a low-privilege account.
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {createHash} from "node:crypto";
import {fileURLToPath,pathToFileURL} from "node:url";
import {resolve} from "node:path";
import {createWorkState} from "../saban/work-state.mjs";
import {runScheduler} from "../saban/scheduler.mjs";

const exec=promisify(execFile);
const ROOT=fileURLToPath(new URL("../../",import.meta.url));
const SUITES=Object.freeze([
 "worksheet","chelan-parcel","flood-worksheet","yakima-sources",
 "yakima-hydrants","yakima-stations","yakima-building-point","yakima-planning",
 "yakima-research","station-road-router","quote-workflow","agency-console","raven-task-adapter"
]);
const SOFTWARE="insurance-property-local-qa-proof";
const digest=v=>createHash("sha256").update(v).digest("hex");
const environment=()=>Object.fromEntries(Object.entries(process.env).filter(([k])=>["PATH","HOME","USER","TMPDIR","TEMP","TMP","SystemRoot","WINDIR"].includes(k)));
function buildQaAssignments({revision,suites=SUITES,workers=3}={}){
 if(typeof revision!=="string"||!(/^[0-9a-f]{40}$/.test(revision)))throw Error("full_revision_required");
 if(!Array.isArray(suites)||!suites.length||suites.length>SUITES.length||new Set(suites).size!==suites.length||suites.some(x=>!SUITES.includes(x)))throw Error("suite_allowlist_required");
 if(!Number.isSafeInteger(workers)||workers<1||workers>4||workers>suites.length)throw Error("bounded_worker_count_required");
 return {revision,physical_workers:workers,assignments:suites.map(s=>({
  agent_id:"qa-"+s,role:"test_runner",work:{kind:"node_test_suite",key:s},idempotency_key:digest(revision+":"+s)
 }))};
}
function suiteCommand(key){
 if(!SUITES.includes(key))throw Error("suite_not_allowlisted");
 return {file:process.execPath,args:["--test","--test-reporter=tap",resolve(ROOT,"systemia/insurance-property",key+".test.mjs")]};
}
async function runSuite({assignment,revision}){
 const key=assignment?.work?.key;
 if(assignment?.role!=="test_runner"||assignment?.work?.kind!=="node_test_suite"||assignment?.agent_id!=="qa-"+key||assignment?.idempotency_key!==digest(revision+":"+key))throw Error("invalid_qa_assignment");
 const cmd=suiteCommand(key);
 let result;
 try{result=await exec(cmd.file,cmd.args,{cwd:ROOT,env:environment(),timeout:120000,maxBuffer:2*1024*1024,windowsHide:true});}
 catch(e){return {suite:key,revision,status:"failed",exit_code:Number.isInteger(e?.code)?e.code:null,output_sha256:digest(String(e?.stdout??"")+"\n"+String(e?.stderr??"")),reason:"test_process_failed_or_timed_out"};}
 const out=String(result.stdout??"");
 const counts={};
 for(const key of ["tests","pass","fail","cancelled","skipped","todo"]){
  const match=out.match(new RegExp("^# "+key+" (\\d+)\\s*$","m"));
  counts[key]=match?Number(match[1]):null;
 }
 const pass=counts.tests>0&&counts.pass===counts.tests&&counts.fail===0&&counts.cancelled===0&&counts.skipped===0&&counts.todo===0;
 return {suite:key,revision,status:pass?"passed":"failed",exit_code:0,counts,output_sha256:digest(out+"\n"+String(result.stderr??"")),reason:pass?null:"nonpassing_or_missing_tap_summary"};
}
async function checkedRevision(){
 const opts={cwd:ROOT,env:environment(),timeout:10000,maxBuffer:1024*1024};
 let rev,dirty;
 try{rev=(await exec("git",["rev-parse","HEAD"],opts)).stdout.trim();}catch{throw Error("qa_git_revision_unavailable");}
 try{dirty=(await exec("git",["status","--porcelain","--untracked-files=all"],opts)).stdout.trim();}catch{throw Error("qa_git_status_unavailable");}
 if(!(/^[0-9a-f]{40}$/.test(rev)))throw Error("qa_invalid_revision");
 if(dirty)throw Error("qa_checkout_dirty");
 return rev;
}
async function runPropertyQaProof({workers=3}={}){
 const revision=await checkedRevision();
 const request=buildQaAssignments({revision,workers});
 const state=createWorkState({softwareId:SOFTWARE,assignments:request.assignments,leaseSeconds:180,maxAttempts:1});
 const started=Date.now();
 const receipt=await runScheduler({state,adapter:{runAssignment:({assignment})=>runSuite({assignment,revision})},physicalWorkers:workers,plan:{software_id:SOFTWARE,logical_agents:request.assignments.length,physical_workers:workers},contract:{software_id:SOFTWARE},rootDir:ROOT});
 const results=Object.values(receipt.state.jobs).map(x=>({job_id:x.job_id,attempts:x.attempts,state:x.state,result:x.result,worker_id:x.metrics?.worker_id??null,duration_ms:x.metrics?.duration_ms??null}));
 const sourceUnchanged=await checkedRevision()===revision;
 const pass=sourceUnchanged&&results.length===request.assignments.length&&results.every(x=>x.state==="completed"&&x.result?.status==="passed");
 return {schema:"evercraft.saban.property-engineering-qa-proof.v1",revision,logical_assignments:request.assignments.length,physical_workers:workers,elapsed_ms:Date.now()-started,source_unchanged:sourceUnchanged,results,passed:pass,live_agent_dispatch:false,remote_execution:false,systemia_execution_grant:false};
}
export {buildQaAssignments,suiteCommand,runPropertyQaProof};
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{const r=await runPropertyQaProof();console.log(JSON.stringify(r,null,2));if(!r.passed)process.exitCode=1;}
 catch(e){const codes=["qa_git_revision_unavailable","qa_git_status_unavailable","qa_invalid_revision","qa_checkout_dirty"];console.error(JSON.stringify({schema:"evercraft.saban.property-engineering-qa-blocker.v1",reason:codes.includes(e?.message)?e.message:"qa_proof_internal_error",passed:false}));process.exitCode=1;}
}
