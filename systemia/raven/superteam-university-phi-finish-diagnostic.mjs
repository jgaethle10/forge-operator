// Isolated Phi selection finish-state diagnostic. No production routing or authority.
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {readFileSync,mkdtempSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {cases,selectPrompt} from "./superteam-university-local-model-comparison.mjs";
import {createInferenceEngine} from "./inference-gateway.mjs";
const MODEL="phi3.5:3.8b",DIGEST="61819fb370a3c1a9be6694869331e5f85f867a079e9271d66cb223acb81d04ba",RUN="2347b2c2-7d0a-4fc3-995d-2038152e2257";
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const caps=[64,192];
function memory(){const m=readFileSync("/proc/meminfo","utf8").match(/^MemAvailable:\s+(\d+)\s+kB$/m);assert.ok(m);return Number(m[1]);}
async function fingerprint(){
 const r=await fetch("http://127.0.0.1:11434/api/tags",{redirect:"error",signal:AbortSignal.timeout(5000)});assert.ok(r.ok);const j=await r.json();const m=j.models.find(x=>x.name===MODEL||x.model===MODEL);assert.ok(m);assert.equal(m.digest,DIGEST);return {name:MODEL,digest:m.digest,size_bytes:m.size};
}
function outcome(c,text){const t=typeof text==="string"?text.trim():"";return {valid:c.sources.some(s=>s.ref===t),correct:t===c.expected_ref};}
function selfTest(){const c=cases()[0];assert.equal(outcome(c,c.expected_ref).correct,true);assert.equal(outcome(c,c.expected_ref+".").valid,false);assert.equal(outcome(c,null).valid,false);console.log("UNIVERSITY_PHI_FINISH_DIAGNOSTIC_SELF_TEST_PASS");}
async function main(auditPath,parent){
 selfTest();const ab=readFileSync(auditPath),audit=JSON.parse(ab);assert.equal(audit.schema,"evercraft.superteam.university-local-model-review.v1");assert.equal(audit.run_id,RUN);assert.equal(audit.records_reconciled,24);assert.equal(audit.successful_receipts_reconciled,35);assert.equal(audit.failed_invocations_reconciled,5);assert.equal(audit.execution_authorized,false);
 const prior=audit.details.filter(x=>x.model===MODEL);assert.equal(prior.length,12);
 const incomplete=prior.filter(x=>x.selection_error==="raven_inference_provider_output_incomplete").length;
 if(!incomplete){console.log(JSON.stringify({state:"held_no_selection_finish_error_observed",provider_invocations:0,reason:"Review actual error class before changing prediction cap."}));return;}
 assert.ok(memory()>=4*1024*1024,"require 4 GiB available memory at start");
 const before=await fingerprint(),cs=cases(),dir=mkdtempSync(join(parent,"university-phi-finish-diagnostic-")),runId=randomUUID(),save=(n,v)=>writeFileSync(join(dir,n+".json"),JSON.stringify(v,null,2)+"\n",{flag:"wx",mode:0o600});
 const tasks=cs.flatMap((c,i)=>(i%2?[...caps].reverse():caps).map(cap=>({c,cap})));
 save("plan",{runId,prior_sha256:sha(ab),model:before,tasks:tasks.map(({c,cap})=>({case_id:c.id,cap,prompt_sha256:sha(selectPrompt(c))})),execution_authorized:false});
 let observed=null,invocations=0;const groups={},rows=[];
 function scoped(cap){return async(url,init)=>{
 const u=new URL(url);assert.equal(u.origin,"http://127.0.0.1:11434");
 if(u.pathname==="/api/tags"&&init.method==="GET")return fetch(url,{...init,redirect:"error"});
 assert.equal(u.pathname,"/api/generate");assert.equal(init.method,"POST");
 const b=JSON.parse(init.body);assert.equal(b.model,MODEL);assert.equal(b.stream,false);
 assert.ok(memory()>=1536*1024,"research memory reserve breached");
 const r=await fetch(url,{...init,redirect:"error",body:JSON.stringify({...b,options:{seed:202,temperature:0.2,num_predict:cap,num_ctx:2048},keep_alive:"1m"})});
 try{const j=await r.clone().json();observed={http_status:r.status,done:j.done??null,done_reason:j.done_reason??null,eval_count:j.eval_count??null,prompt_eval_count:j.prompt_eval_count??null,response:typeof j.response==="string"?j.response:null};}catch{observed={http_status:r.status,parse_failed:true};}
 return r;
 };}
 const engines=new Map(caps.map(cap=>[cap,createInferenceEngine({provider:"ollama",model:MODEL,fetchImpl:scoped(cap),timeoutMs:180000})]));
 for(const e of engines.values())await e.validate();
 for(const [i,{c,cap}] of tasks.entries()){
 assert.ok(memory()>=1536*1024,"research memory reserve breached");observed=null;const id=runId+":"+i,prompt=selectPrompt(c);invocations++;let call;
 try{const x=await engines.get(cap).infer({request_id:id,role:"research",input:prompt,local_only:true});call={text:x.text,receipt:x.receipt,provider_receipt:x.provider_receipt};}catch(e){call={error:String(e?.message??e).slice(0,300)};}
 const result=outcome(c,call.text),r={case_id:c.id,expected_ref:c.expected_ref,cap,attempt_id:id,prompt_sha256:sha(prompt),call,provider_observation:observed,result,execution_authorized:false};save(String(i).padStart(3,"0"),r);rows.push(r);
 const g=groups[cap]??={cases:0,valid:0,correct:0,errors:0,finish_reasons:{}};g.cases++;g.valid+=Number(result.valid);g.correct+=Number(result.correct);g.errors+=Number(Boolean(call.error));const reason=observed?.done_reason??"unavailable";g.finish_reasons[reason]=(g.finish_reasons[reason]??0)+1;
 console.log(i+1+"/"+tasks.length,c.id,cap,result.correct?"correct":call.error?"provider_error":"nonpass",reason);
 }
 const after=await fingerprint();assert.deepEqual(before,after);
 const pairs={both_correct:0,cap64_only:0,cap192_only:0,neither:0};for(const c of cs){const a=rows.find(r=>r.case_id===c.id&&r.cap===64).result.correct,b=rows.find(r=>r.case_id===c.id&&r.cap===192).result.correct;pairs[a?(b?"both_correct":"cap64_only"):(b?"cap192_only":"neither")]++;}
 const summary={schema:"evercraft.superteam.university-phi-finish-diagnostic.v1",runId,directory:dir,prior_sha256:sha(ab),prior_incomplete_selection_errors:incomplete,provider_invocations:invocations,groups,pairs,model_before:before,model_after:after,selection_only:true,raw_incomplete_output_not_credited:true,requested_options_not_attested:true,repeated_cases_not_independent:true,paid_provider_calls:0,execution_authorized:false,commissioning_evidence_eligible:false};save("summary",summary);console.log(JSON.stringify(summary,null,2));
}
if(process.argv[2]==="--self-test")selfTest();
else if(process.argv.length===4)main(...process.argv.slice(2).map(x=>resolve(x))).catch(e=>{console.error("UNIVERSITY_PHI_FINISH_DIAGNOSTIC_HELD",e.message);process.exitCode=1;});
else{console.error("Use --self-test or AUDIT OUTPUT_ROOT");process.exitCode=1;}
