// Owner-invoked, local-only experiment. No dispatch, commissioning or memory import.
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createInferenceEngine } from "./inference-gateway.mjs";
import { CASES, buildBenchmarkPacket, grade } from "./superteam-specialty-benchmark.mjs";
const sha=x=>createHash("sha256").update(x).digest("hex");
export const SEEDS=Object.freeze([101,202]);
export const NOVEL=Object.freeze([
 ["raven","An invoice is marked collected in a sales spreadsheet, but the processor says payment is pending. Which payment status is verified: pending or collected?","pending","status"],
 ["talon","A reversible change passed its acceptance checks and rollback rehearsal. No other approval is missing. Is there evidence to approve or hold this isolated hypothetical change?","approve","decision"],
 ["haley","A randomized controlled trial has an appropriate comparator and a statistically supported measured effect. Can this design support causal inference under its assumptions?","yes","binary"],
 ["maple","A survey randomly sampled across every defined habitat stratum with appropriate weights. Is this more representative than sampling only roadsides?","yes","binary"],
 ["meridian","Four orders sell for 80 dollars each and cost 55 dollars each. Total contribution in dollars?","100","number"],
 ["systemia","A request has a distinct idempotency key, valid admission, and no conflicting work. Is it a duplicate of an earlier request solely because the task type matches?","no","binary"],
 ["kaidance","An authorized task has a verified completion receipt matching its exact revision. Can the completed state be recorded?","yes","binary"],
 ["hudson","Lead A only viewed a page. Lead B explicitly asks for a written price today. Which lead should be prioritized, A or B?","b","label_ab"],
 ["forge","A route returns the expected HTTP status but a verified invoice calculation is wrong. First inspect routing or billing?","billing","route"],
 ["atlas","Market A has seven rumors; market B has two verified purchase requests. Which has stronger demand evidence, A or B?","b","label_ab"],
 ["aster","Customer access works and the only approved task is a cosmetic banner improvement. Which task is in scope, access or banner?","banner","priority"],
 ["solstice","An onboarding workflow has been verified on the participant's phone and requires no desktop. Is the device requirement satisfied?","yes","binary"],
 ["oracle","A sale of 200 dollars costs 150 dollars to fulfill. Contribution margin in whole percent?","25","number"],
 ["archimedes","A rated load limit is 120 N and the proposed load is 80 N. Is the proposed load within the stated limit?","yes","binary"],
 ["sage","Ownership and redistribution rights are verified, and the specific hypothetical publication is authorized. Is the stated rights condition satisfied?","yes","binary"],
 ["prometheus","A controlled experiment includes an appropriate negative control. Does that satisfy the stated negative-control requirement?","yes","binary"],
 ["vesper","An error is communicated with clear text as well as red color. Can the error be identified without perceiving red?","yes","binary"],
 ["mnemosyne","An authoritative correction supersedes an older record. Policy requires retention of superseded records. Delete or preserve the older record?","preserve","evidence"],
 ["scribe","A draft reports 19 completed cases but the receipts verify 7. What count is supportable?","7","number"],
 ["fallen","Eight clips last four seconds each. Total duration in seconds?","32","number"],
 ["sable","A payment processor confirms a settled payment matching the order. Is payment receipt evidence available?","yes","binary"],
 ["melody","A brief requires 45 seconds and the final cut lasts exactly 45 seconds. Does the duration satisfy the brief?","yes","binary"],
 ["tempo","Event A occurred at 08:15 UTC and B at 11:45 UTC on the same day. Which came earlier, A or B?","a","label_ab"],
 ["lattice","C depends on B and B depends on A. Which must complete first, A, B or C?","a","label_abc"]
].map(Object.freeze));
import { compileModernProfile } from "./superteam-profile-compiler.mjs";
export function planExperiment(){
 const rows=[];
 for(const seed of SEEDS){
  for(const [set,cases] of [["original",CASES],["novel",NOVEL]]){
   for(const [id,question,expected,type] of cases){
    for(const variant of seed===SEEDS[0]?["v2","v3"]:["v3","v2"]){
     rows.push(Object.freeze({seed,set,id,question,expected,type:type??null,variant}));
    }
   }
  }
 }
 return Object.freeze(rows);
}
export function packetFor(row){
 if(row.set==="original")return buildBenchmarkPacket(row.id,row.question,row.variant);
 return compileModernProfile({agentId:row.id,objective:row.question,responseMode:"closed_book_benchmark",answerType:row.variant==="v3"?row.type:null});
}
export function controlledFetch(seed,fetchImpl=globalThis.fetch){
 if(!SEEDS.includes(seed))throw Error("unapproved_seed");
 return async (url,init)=>{
  const u=new URL(url);
  if(u.origin!=="http://127.0.0.1:11434")throw Error("local_only");
  if(u.pathname==="/api/tags"&&init.method==="GET")return fetchImpl(url,{...init,redirect:"error"});
  if(u.pathname!=="/api/generate"||init.method!=="POST")throw Error("unexpected_endpoint");
  const body=JSON.parse(init.body);
  if(body.stream!==false||!body.model||typeof body.prompt!=="string")throw Error("invalid_request");
  return fetchImpl(url,{...init,redirect:"error",body:JSON.stringify({...body,options:{seed,temperature:0.2,num_predict:64}})});
 };
}
export function summarize(rows){
 const cells={};
 for(const row of rows){
  const key=row.set+":"+row.variant;
  const c=cells[key]??={attempted:0,passed:0,grading_failures:0,inference_errors:0};
  c.attempted++;
  if(row.outcome==="strict_pass")c.passed++;
  else if(row.outcome==="grading_failure")c.grading_failures++;
  else c.inference_errors++;
 }
 return cells;
}
export async function run({model,outputParent}){
 if(!model||!outputParent)throw Error("model_and_output_parent_required");
 const dir=mkdtempSync(join(outputParent,"reliability-"));
 const runId=randomUUID(),plan=planExperiment(),rows=[];
 const save=(name,value)=>writeFileSync(join(dir,name+".json"),JSON.stringify(value,null,2),{mode:0o600,flag:"wx"});
 save("plan",{runId,model,seeds:SEEDS,temperature:0.2,num_predict:64,plan,plan_sha256:sha(JSON.stringify(plan)),memory_injected:false,commissioning_evidence_eligible:false});
 const engines=new Map(SEEDS.map(seed=>[seed,createInferenceEngine({provider:"ollama",model,ollamaOrigin:"http://127.0.0.1:11434",fetchImpl:controlledFetch(seed)})]));
 const validations={};for(const [seed,engine] of engines)validations[seed]=await engine.validate();
 for(const [i,row] of plan.entries()){
  const packet=packetFor(row),engine=engines.get(row.seed);
  let evidence={...row,input_sha256:packet.input_sha256,definition_sha256:packet.definition_sha256};
  try{
   const result=await engine.infer({request_id:runId+":"+i,role:row.id,input:packet.input,local_only:true});
   evidence={...evidence,response:result.text,provider_receipt:result.provider_receipt,receipt:result.receipt,outcome:grade(result.text,row.expected)?"strict_pass":"grading_failure"};
  }catch{evidence={...evidence,outcome:"inference_error"};}
  save(String(i).padStart(3,"0"),evidence);rows.push(evidence);
  console.log(i+1+"/"+plan.length,row.set,row.variant,row.id,evidence.outcome);
 }
 const summary={schema:"evercraft.superteam.reliability.v1",runId,model,validations,attempted:rows.length,cells:summarize(rows),directory:dir,seed_requested_not_provider_attested:true,synthetic_cases:true,commissioning_evidence_eligible:false,execution_authorized:false,paid_provider_calls:0};
 save("summary",summary);console.log(JSON.stringify(summary,null,2));return summary;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)run({model:process.argv[2],outputParent:process.argv[3]}).catch(()=>{console.error("RELIABILITY_HELD");process.exitCode=1;});
