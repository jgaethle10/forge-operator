// University research-only structured decoding experiment and original finish-state review.
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {readFileSync,readdirSync,mkdtempSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {cases,selectPrompt} from "./superteam-university-local-model-comparison.mjs";
import {createInferenceEngine} from "./inference-gateway.mjs";
const PRIOR="sha256:517243b304a43b40e16432cebf7c7d76e68428112d335bbad60009b6ff2caa4c",RUN="e154eef1-6174-492d-9cca-0602cf836148";
const models=["qwen2.5:1.5b","phi3.5:3.8b"],digests=["65ec06548149b04c096a120e4a6da9d4017ea809c91734ea5631e89f96ddc57b","61819fb370a3c1a9be6694869331e5f85f867a079e9271d66cb223acb81d04ba"];
const arms=["json_prompt_only","json_schema"],options={seed:202,temperature:0.2,num_predict:64,num_ctx:2048};
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const schema={type:"object",properties:{source_ref:{type:"string",enum:["S1","S2","S3"]}},required:["source_ref"],additionalProperties:false};
export function parse(text){const m=typeof text==="string"?text.trim().match(/^\{\s*"source_ref"\s*:\s*"(S[123])"\s*\}$/):null;return m?.[1]??null;}
export function prompt(c){return selectPrompt(c).replace("Return only its ID.","Return one JSON object with the single key source_ref and one of S1, S2, S3 as its string value. No explanation or other keys.");}
function selfTest(){
 assert.equal(parse('{"source_ref":"S2"}'),"S2");assert.equal(parse('{ "source_ref" : "S1" }'),"S1");
 for(const t of ['S1','{"source_ref":"S1","source_ref":"S2"}','{"source_ref":"S4"}','{"source_ref":"S1","other":1}','{"source_ref":1}','{"source_ref":"S1"} extra'])assert.equal(parse(t),null);
 for(const c of cases()){assert.ok(prompt(c).includes("single key source_ref"));assert.equal(schema.properties.source_ref.enum.length,c.sources.length);}
 console.log("UNIVERSITY_STRUCTURED_SELECTION_SELF_TEST_PASS");
}
export function review(priorPath,dir){
 const pb=readFileSync(priorPath);assert.equal(sha(pb),PRIOR);const prior=JSON.parse(pb);
 assert.equal(prior.records_reconciled,24);assert.equal(prior.successful_receipts_reconciled,35);assert.equal(prior.failed_invocations_reconciled,5);assert.equal(prior.execution_authorized,false);
 const hashes={},read=n=>{const b=readFileSync(join(dir,n));hashes[n]=sha(b);return JSON.parse(b);};
 const p=read("plan.json"),s=read("summary.json");assert.equal(p.runId,RUN);assert.equal(s.runId,RUN);assert.equal(p.prior_sha256,PRIOR);assert.equal(s.prior_sha256,PRIOR);assert.equal(s.provider_invocations,24);assert.equal(s.execution_authorized,false);assert.equal(s.paid_provider_calls,0);
 assert.deepEqual(p.model,s.model_before);assert.deepEqual(s.model_before,s.model_after);assert.equal(p.model.digest,digests[1]);
 const tasks=cases().flatMap((c,i)=>(i%2?[192,64]:[64,192]).map(cap=>({c,cap})));
 assert.deepEqual(p.tasks,tasks.map(({c,cap})=>({case_id:c.id,cap,prompt_sha256:sha(selectPrompt(c))})));
 assert.deepEqual(readdirSync(dir).filter(n=>/^\d+\.json$/.test(n)).sort(),tasks.map((_,i)=>String(i).padStart(3,"0")+".json"));
 const groups={},rows=[];let receipts=0,failed=0;
 for(const [i,{c,cap}] of tasks.entries()){
 const r=read(String(i).padStart(3,"0")+".json"),id=RUN+":"+i;assert.equal(r.case_id,c.id);assert.equal(r.expected_ref,c.expected_ref);assert.equal(r.cap,cap);assert.equal(r.attempt_id,id);assert.equal(r.prompt_sha256,sha(selectPrompt(c)));assert.equal(r.execution_authorized,false);
 const o=r.provider_observation;assert.ok(o);assert.equal(o.http_status,200);
 if(r.call.error){assert.equal(r.call.error,"raven_inference_provider_output_incomplete");assert.equal(o.done_reason,"length");assert.ok(!r.call.receipt);failed++;}
 else{assert.equal(o.done_reason,"stop");const b=r.call.receipt;assert.equal(b.request_id,id);assert.equal(b.model,models[1]);assert.equal(b.provider,"ollama");assert.equal(b.prompt_sha256,r.prompt_sha256);assert.equal(b.output_sha256,sha(r.call.text));assert.equal(r.call.provider_receipt,sha(JSON.stringify(b)));assert.equal(b.external_side_effects_authorized,false);assert.equal(o.response.replace(/[\u0000-\u001f]+/g," ").trim(),r.call.text);receipts++;}
 const t=r.call.text?.trim(),result={valid:c.sources.some(x=>x.ref===t),correct:t===c.expected_ref};assert.deepEqual(r.result,result);
 const g=groups[cap]??={cases:0,valid:0,correct:0,errors:0,finish_reasons:{}};g.cases++;g.valid+=Number(result.valid);g.correct+=Number(result.correct);g.errors+=Number(Boolean(r.call.error));g.finish_reasons[o.done_reason]=(g.finish_reasons[o.done_reason]??0)+1;
 rows.push({case_id:c.id,cap,result,finish_reason:o.done_reason,eval_count:o.eval_count,raw_response:o.response});
 }
 assert.equal(receipts,17);assert.equal(failed,7);assert.deepEqual(groups,s.groups);
 const pairs={both_correct:0,cap64_only:0,cap192_only:0,neither:0};for(const c of cases()){const a=rows.find(r=>r.case_id===c.id&&r.cap===64).result.correct,b=rows.find(r=>r.case_id===c.id&&r.cap===192).result.correct;pairs[a?(b?"both_correct":"cap64_only"):(b?"cap192_only":"neither")]++;}assert.deepEqual(pairs,s.pairs);
 return {schema:"evercraft.superteam.university-phi-finish-review.v1",run_id:RUN,prior_sha256:PRIOR,source_sha256:hashes,records_reconciled:24,successful_receipts_reconciled:receipts,failed_invocations_reconciled:failed,groups,pairs,rows,original_scores_unchanged:true,raw_incomplete_output_not_credited:true,new_inference_calls:0,execution_authorized:false,commissioning_evidence_eligible:false};
}
function memory(){const m=readFileSync("/proc/meminfo","utf8").match(/^MemAvailable:\s+(\d+)\s+kB$/m);assert.ok(m);return Number(m[1]);}
async function inventory(){const r=await fetch("http://127.0.0.1:11434/api/tags",{redirect:"error",signal:AbortSignal.timeout(5000)});assert.ok(r.ok);const x=await r.json();return models.map((name,i)=>{const m=x.models.find(x=>x.name===name||x.model===name);assert.ok(m);assert.equal(m.digest,digests[i]);return {name,digest:m.digest,size_bytes:m.size};});}
async function main(mode,priorPath,finishDir,parent){
 selfTest();const original=review(priorPath,finishDir),dir=mkdtempSync(join(parent,"university-structured-selection-")),runId=randomUUID(),save=(n,v)=>writeFileSync(join(dir,n+".json"),JSON.stringify(v,null,2)+"\n",{flag:"wx",mode:0o600});
 save("finish-review",original);const {rows,source_sha256,...publicReview}=original;console.log(JSON.stringify(publicReview,null,2));
 const cs=cases(),tasks=[...models.flatMap(model=>cs.slice(0,6).flatMap((c,i)=>(i%2?[...arms].reverse():arms).map(arm=>({model,c,arm})))),...[...models].reverse().flatMap(model=>cs.slice(6).flatMap((c,i)=>(i%2?[...arms].reverse():arms).map(arm=>({model,c,arm}))))];
 save("plan",{runId,prior_sha256:sha(JSON.stringify(original)),models,requested_options:options,format_schema:schema,tasks:tasks.map(({model,c,arm})=>({model,case_id:c.id,arm,prompt_sha256:sha(prompt(c))})),execution_authorized:false});
 let calls=0,observed=null;const results=[],groups={};let before=null,after=null;
 if(mode==="--run-local"){
 assert.ok(memory()>=4*1024*1024,"require 4 GiB available memory at start");
 before=await inventory();save("inventory-before",before);
 function scoped(model,arm){return async(url,init)=>{
 const u=new URL(url);assert.equal(u.origin,"http://127.0.0.1:11434");
 if(u.pathname==="/api/tags"&&init.method==="GET")return fetch(url,{...init,redirect:"error"});
 assert.equal(u.pathname,"/api/generate");assert.equal(init.method,"POST");const b=JSON.parse(init.body);assert.equal(b.model,model);assert.equal(b.stream,false);assert.ok(memory()>=1536*1024,"research memory reserve breached");
 const r=await fetch(url,{...init,redirect:"error",body:JSON.stringify({...b,options,keep_alive:"1m",...(arm==="json_schema"?{format:schema}:{})})});
 try{const j=await r.clone().json();observed={http_status:r.status,done:j.done??null,done_reason:j.done_reason??null,eval_count:j.eval_count??null,response:typeof j.response==="string"?j.response:null};}catch{observed={http_status:r.status,parse_failed:true};}return r;
 };}
 const engines=new Map();for(const model of models)for(const arm of arms){const e=createInferenceEngine({provider:"ollama",model,fetchImpl:scoped(model,arm),timeoutMs:180000});await e.validate();engines.set(model+":"+arm,e);}
 for(const [i,{model,c,arm}] of tasks.entries()){
 assert.ok(memory()>=1536*1024,"research memory reserve breached");const id=runId+":"+i,input=prompt(c),start=performance.now();observed=null;calls++;let call;
 try{const x=await engines.get(model+":"+arm).infer({request_id:id,role:"research",input,local_only:true});call={text:x.text,receipt:x.receipt,provider_receipt:x.provider_receipt};}
 catch(e){call={error:String(e?.message??e).slice(0,300)};}
 const ref=parse(call.text),correct=ref===c.expected_ref,r={model,case_id:c.id,arm,attempt_id:id,expected_ref:c.expected_ref,prompt_sha256:sha(input),call,provider_observation:observed,parsed_ref:ref,correct,elapsed_ms:Math.round(performance.now()-start),execution_authorized:false};save(String(i).padStart(3,"0"),r);results.push(r);
 const k=model+":"+arm,g=groups[k]??={cases:0,valid:0,correct:0,wrong_valid:0,errors:0,finish_reasons:{},elapsed_ms:0};g.cases++;g.valid+=Number(ref!==null);g.correct+=Number(correct);g.wrong_valid+=Number(ref!==null&&!correct);g.errors+=Number(Boolean(call.error));g.elapsed_ms+=r.elapsed_ms;const why=observed?.done_reason??"unavailable";g.finish_reasons[why]=(g.finish_reasons[why]??0)+1;
 console.log(i+1+"/"+tasks.length,model,c.id,arm,correct?"correct":call.error?"provider_error":"nonpass",why);
 }
 after=await inventory();save("inventory-after",after);assert.deepEqual(before,after);
 }
 const pairs={};if(results.length)for(const model of models){const p=pairs[model]={both_correct:0,prompt_only:0,schema_only:0,neither:0};for(const c of cs){const a=results.find(x=>x.model===model&&x.case_id===c.id&&x.arm===arms[0]).correct,b=results.find(x=>x.model===model&&x.case_id===c.id&&x.arm===arms[1]).correct;p[a?(b?"both_correct":"prompt_only"):(b?"schema_only":"neither")]++;}}
 const summary={schema:"evercraft.superteam.university-structured-selection.v1",runId,directory:dir,planned:48,processed:results.length,provider_invocations:calls,groups,pairs,inventory_before:before,inventory_after:after,prior_finish_records_reconciled:24,prior_finish_receipts_reconciled:17,prior_finish_failures_reconciled:7,same_prompt_across_format_arms:true,selection_only:true,repeated_cases_not_independent:true,requested_options_not_attested:true,raw_incomplete_output_not_credited:true,paid_provider_calls:0,execution_authorized:false,commissioning_evidence_eligible:false};save("summary",summary);console.log(JSON.stringify(summary,null,2));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
if(process.argv[2]==="--self-test")selfTest();
else if(process.argv.length===6&&["--prepare","--run-local"].includes(process.argv[2]))main(process.argv[2],...process.argv.slice(3).map(x=>resolve(x))).catch(e=>{console.error("UNIVERSITY_STRUCTURED_SELECTION_HELD",e.message);process.exitCode=1;});
else{console.error("Use --self-test or --prepare|--run-local ORIGINAL_MODEL_REVIEW FINISH_RUN_DIR OUTPUT_ROOT");process.exitCode=1;}
}
