// Local-only synthetic code proposal canary. Generated source is inert review data.
// Reuses Raven inference and Saban's scheduler; no model download or shell execution.
import {createHash,randomUUID} from "node:crypto";
import {createInferenceEngine} from "../raven/inference-gateway.mjs";
import {createWorkState} from "../saban/work-state.mjs";
import {runScheduler} from "../saban/scheduler.mjs";
import {pathToFileURL} from "node:url";
import {resolve} from "node:path";
const MODEL="qwen2.5:1.5b";
const TASKS=Object.freeze({
 area:Object.freeze({file:"area.mjs",requirement:"Export a JavaScript function named area taking width and height and returning their product. No dependencies."}),
 distance:Object.freeze({file:"distance.mjs",requirement:"Export a JavaScript function named feetToMiles taking feet and returning feet divided by 5280. No dependencies."})
});
const hash=x=>"sha256:"+createHash("sha256").update(x,"utf8").digest("hex");
const software="synthetic-engineering-model-proposal";
function promptFor(key){
 if(!Object.hasOwn(TASKS,key))throw Error("unknown_synthetic_task");
 const t=TASKS[key];
 return "For a disposable synthetic engineering exercise, "+t.requirement+" Return only a JSON object with exactly the keys file and source. file must be "+JSON.stringify(t.file)+". source is a JavaScript module string. Do not provide commands, markdown, additional files or explanations. This output will be reviewed and not automatically executed.";
}
function parseProposal(key,text){
 if(!Object.hasOwn(TASKS,key)||typeof text!=="string"||Buffer.byteLength(text,"utf8")>8192)throw Error("proposal_invalid");
 let p;try{p=JSON.parse(text)}catch{throw Error("proposal_json_required");}
 if(!p||Array.isArray(p)||Object.keys(p).length!==2||!Object.hasOwn(p,"file")||!Object.hasOwn(p,"source")||p.file!==TASKS[key].file||typeof p.source!=="string"||!p.source.trim()||Buffer.byteLength(p.source,"utf8")>4096||p.source.includes("\u0000"))throw Error("proposal_scope_invalid");
 return {file:p.file,source:p.source,source_sha256:hash(p.source),review_required:true,execution_authorized:false};
}
async function runLocalEngineeringProposals({approved=false,workers=1,fetchImpl=globalThis.fetch}={}){
 if(approved!==true)throw Error("explicit_local_synthetic_approval_required");
 if(!Number.isSafeInteger(workers)||workers<1||workers>2)throw Error("worker_limit");
 const engine=createInferenceEngine({provider:"ollama",model:MODEL,ollamaOrigin:"http://127.0.0.1:11434",timeoutMs:120000,fetchImpl});
 const validation=await engine.validate();
 if(validation.status!=="available"||validation.provider!=="ollama"||validation.model!==MODEL||validation.inference_performed!==false)throw Error("local_model_unavailable");
 const keys=Object.keys(TASKS);
 const assignments=keys.map(key=>({agent_id:"proposal-"+key,role:"code_proposer",work:{kind:"synthetic_code_proposal",key},idempotency_key:hash(promptFor(key))}));
 const state=createWorkState({softwareId:software,assignments,leaseSeconds:180,maxAttempts:1});
 const candidates=new Map();
 const receipt=await runScheduler({state,physicalWorkers:workers,plan:{software_id:software,logical_agents:keys.length,physical_workers:workers},contract:{software_id:software},adapter:{async runAssignment({assignment}){
  const key=assignment?.work?.key,prompt=promptFor(key);
  if(assignment.role!=="code_proposer"||assignment.agent_id!=="proposal-"+key||assignment.idempotency_key!==hash(prompt))throw Error("assignment_invalid");
  const requestId="synthetic-engineering-"+key+"-"+randomUUID();
  const result=await engine.infer({request_id:requestId,role:"code_proposer",input:prompt,local_only:true});
  const r=result.receipt;
  if(result.status!=="completed"||result.provider!=="ollama"||![MODEL,MODEL+":latest"].includes(result.model)||r?.request_id!==requestId||r?.role!=="code_proposer"||r?.provider!=="ollama"||r?.model!==result.model||r?.credential_ref!==null||r?.prompt_sha256!==hash(prompt)||r?.output_sha256!==hash(result.text)||result.provider_receipt!==hash(JSON.stringify(r))||r?.external_side_effects_authorized!==false)throw Error("inference_receipt_mismatch");
  const p=parseProposal(key,result.text);
  candidates.set(key,p);
  return {key,source_sha256:p.source_sha256,provider_receipt:result.provider_receipt,model:result.model,review_required:true,execution_authorized:false};
 }}});
 const results=Object.values(receipt.state.jobs).map(j=>({state:j.state,worker_id:j.metrics?.worker_id??null,result:j.result}));
 const complete=results.length===keys.length&&results.every(j=>j.state==="completed")&&candidates.size===keys.length;
 return {schema:"evercraft.saban.local-code-proposal.v1",model:MODEL,logical_assignments:keys.length,physical_workers:workers,provider_validation_receipt:validation.validation_receipt,proposal_generation_complete:complete,results,candidates:complete?keys.map(k=>candidates.get(k)):[],source_execution:false,patch_applied:false,independent_provider_attestation:false,live_agent_dispatch:false,systemia_execution_grant:false};
}
export {promptFor,parseProposal,runLocalEngineeringProposals};
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 if(process.argv.length!==3||process.argv[2]!=="--local-synthetic"){console.error("Explicit --local-synthetic required. No model call made.");process.exitCode=1;}
 else try{const r=await runLocalEngineeringProposals({approved:true});console.log(JSON.stringify(r,null,2));if(!r.proposal_generation_complete)process.exitCode=1;}catch{console.error("Local synthetic proposal blocked or failed; no source executed.");process.exitCode=1;}
}
