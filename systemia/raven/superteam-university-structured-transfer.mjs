// University research only: reconcile structured selection and test fresh multi-source inference.
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {readFileSync,readdirSync,mkdtempSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {cases} from "./superteam-university-local-model-comparison.mjs";
import {parse as oldParse,prompt as oldPrompt,review as finishReview} from "./superteam-university-structured-selection.mjs";
import {createInferenceEngine} from "./inference-gateway.mjs";
const RUN="430f4b37-f3bd-4f38-9454-ad07407d85c0";
const models=["qwen2.5:1.5b","phi3.5:3.8b"],digests=["65ec06548149b04c096a120e4a6da9d4017ea809c91734ea5631e89f96ddc57b","61819fb370a3c1a9be6694869331e5f85f867a079e9271d66cb223acb81d04ba"];
const arms=["json_prompt_only","json_schema"],options={seed:202,temperature:0.2,num_predict:96,num_ctx:2048};
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
export function audit(prior,finish,dir){
 const old=finishReview(prior,finish),hashes={},read=n=>{const b=readFileSync(join(dir,n));hashes[n]=sha(b);return JSON.parse(b);};
 const saved=read("finish-review.json"),p=read("plan.json"),s=read("summary.json"),before=read("inventory-before.json"),after=read("inventory-after.json");
 assert.deepEqual(saved,old);assert.equal(p.prior_sha256,sha(JSON.stringify(old)));assert.equal(p.runId,RUN);assert.equal(s.runId,RUN);assert.equal(s.processed,48);assert.equal(s.provider_invocations,48);assert.equal(s.execution_authorized,false);assert.equal(s.paid_provider_calls,0);
 assert.deepEqual(before,after);assert.deepEqual(before,s.inventory_before);assert.deepEqual(after,s.inventory_after);assert.deepEqual(before.map(x=>x.name),models);assert.deepEqual(before.map(x=>x.digest),digests);
 assert.deepEqual(p.models,models);assert.deepEqual(p.requested_options,{seed:202,temperature:0.2,num_predict:64,num_ctx:2048});assert.deepEqual(p.format_schema,{type:"object",properties:{source_ref:{type:"string",enum:["S1","S2","S3"]}},required:["source_ref"],additionalProperties:false});
 const cs=cases(),tasks=[...models.flatMap(model=>cs.slice(0,6).flatMap((c,i)=>(i%2?[...arms].reverse():arms).map(arm=>({model,c,arm})))),...[...models].reverse().flatMap(model=>cs.slice(6).flatMap((c,i)=>(i%2?[...arms].reverse():arms).map(arm=>({model,c,arm}))))];
 assert.deepEqual(p.tasks,tasks.map(({model,c,arm})=>({model,case_id:c.id,arm,prompt_sha256:sha(oldPrompt(c))})));
 assert.deepEqual(readdirSync(dir).filter(n=>/^\d+\.json$/.test(n)).sort(),tasks.map((_,i)=>String(i).padStart(3,"0")+".json"));
 let receipts=0,failed=0;const groups={},rows=[];
 for(const [i,{model,c,arm}] of tasks.entries()){
 const r=read(String(i).padStart(3,"0")+".json"),id=RUN+":"+i;assert.equal(r.model,model);assert.equal(r.case_id,c.id);assert.equal(r.arm,arm);assert.equal(r.attempt_id,id);assert.equal(r.expected_ref,c.expected_ref);assert.equal(r.prompt_sha256,sha(oldPrompt(c)));assert.equal(r.execution_authorized,false);
 const o=r.provider_observation;assert.ok(o);assert.equal(o.http_status,200);
 if(r.call.error){assert.equal(r.call.error,"raven_inference_provider_output_incomplete");assert.equal(o.done_reason,"length");assert.ok(!r.call.receipt);failed++;}
 else{assert.equal(o.done_reason,"stop");const b=r.call.receipt;assert.equal(b.request_id,id);assert.equal(b.model,model);assert.equal(b.provider,"ollama");assert.equal(b.prompt_sha256,r.prompt_sha256);assert.equal(b.output_sha256,sha(r.call.text));assert.equal(r.call.provider_receipt,sha(JSON.stringify(b)));assert.equal(b.external_side_effects_authorized,false);assert.equal(o.response.replace(/[\u0000-\u001f]+/g," ").trim(),r.call.text);receipts++;}
 const ref=oldParse(r.call.text),correct=ref===c.expected_ref;assert.equal(r.parsed_ref,ref);assert.equal(r.correct,correct);
 const g=groups[model+":"+arm]??={cases:0,valid:0,correct:0,wrong_valid:0,errors:0,finish_reasons:{},elapsed_ms:0};g.cases++;g.valid+=Number(ref!==null);g.correct+=Number(correct);g.wrong_valid+=Number(ref!==null&&!correct);g.errors+=Number(Boolean(r.call.error));g.elapsed_ms+=r.elapsed_ms;g.finish_reasons[o.done_reason]=(g.finish_reasons[o.done_reason]??0)+1;rows.push(r);
 }
 assert.equal(receipts,36);assert.equal(failed,12);assert.deepEqual(groups,s.groups);
 const pairs={};for(const model of models){const p=pairs[model]={both_correct:0,prompt_only:0,schema_only:0,neither:0};for(const c of cs){const a=rows.find(x=>x.model===model&&x.case_id===c.id&&x.arm===arms[0]).correct,b=rows.find(x=>x.model===model&&x.case_id===c.id&&x.arm===arms[1]).correct;p[a?(b?"both_correct":"prompt_only"):(b?"schema_only":"neither")]++;}}assert.deepEqual(pairs,s.pairs);
 return {schema:"evercraft.superteam.university-structured-selection-review.v1",run_id:RUN,source_sha256:hashes,records_reconciled:48,successful_receipts_reconciled:receipts,failed_invocations_reconciled:failed,groups,pairs,wrong_schema_cases:rows.filter(r=>r.arm==="json_schema"&&!r.correct).map(r=>({model:r.model,case_id:r.case_id,expected_ref:r.expected_ref,parsed_ref:r.parsed_ref})),original_scores_unchanged:true,new_inference_calls:0,execution_authorized:false};
}
// Independent of earlier case texts, but internally authored, not blind/external.
const raw=[
 ["S1","single","Did the north pump pass its current pressure inspection?",["Current north pump inspection: pressure test passed.","Previous north pump inspection: failed.","Current south pump inspection: passed."],["R1"],"yes"],
 ["S2","single","Is the current west bridge inspection complete?",["East bridge inspection is complete.","West bridge current inspection remains incomplete.","West bridge inspection last year was complete."],["R2"],"no"],
 ["S3","single","Is the current port gate sensor's status known?",["Old port gate sensor was active.","Current warehouse sensor is active.","Current port gate sensor telemetry reports status unknown."],["R3"],"no"],
 ["S4","single","Did the depot ship any crates in the June reporting window?",["June depot signed shipment log records zero crates shipped.","May shipment log records 18 crates.","June order book lists 9 unshipped crates."],["R1"],"no"],
 ["J1","joint","Did the north depot satisfy both the signed inspection and access review requirements?",["North depot current signed inspection passed.","North depot current access review passed.","South depot access review failed."],["R1","R2"],"yes"],
 ["J2","joint","Does the current east drone rehearsal satisfy both the battery and weather requirements?",["East drone current battery requirement passed.","West drone weather requirement passed.","East drone current weather requirement failed."],["R1","R3"],"no"],
 ["J3","joint","Does the current pilot have both required independent approvals?",["Prior pilot had both approvals.","Current pilot has technical approval.","Current pilot has documented operations approval."],["R2","R3"],"yes"],
 ["J4","joint","Are both required components verified for the current water test?",["Current water test filter verification passed.","Current water test flow verification is not recorded.","Previous water test verified both components."],["R1","R2"],"unknown"],
 ["N1","none","Did the northern station's current audit pass?",["Southern station current audit passed.","Northern station prior audit passed.","Northern station audit next month is planned."],[],"unknown"],
 ["N2","none","Did the current relief shipment reach Clinic A?",["Current shipment reached Clinic B.","Clinic A received a shipment last year.","Clinic A is scheduled to receive a shipment next week."],[],"unknown"],
 ["N3","none","Has the current west laboratory calibration been verified?",["West laboratory plans calibration next quarter.","East laboratory current calibration verified.","West laboratory calibration was verified in the previous cycle."],[],"unknown"],
 ["N4","none","Did the current production release obtain security approval?",["The previous production release obtained security approval.","Current rehearsal release obtained security approval.","Current production release obtained design approval."],[],"unknown"]
];
export const fresh=()=>raw.map(([id,kind,question,records,refs,decision])=>({id,kind,question,sources:records.map((text,i)=>({ref:"R"+(i+1),text})),refs,decision}));
const schema={type:"object",properties:{refs:{type:"array",items:{type:"string",enum:["R1","R2","R3"]},maxItems:3,uniqueItems:true},decision:{type:"string",enum:["yes","no","unknown"]}},required:["refs","decision"],additionalProperties:false};
export function parse(text){
 const t=typeof text==="string"?text.trim():"",arr='\\[\\s*(?:"R[123]"(?:\\s*,\\s*"R[123]"){0,2})?\\s*\\]',dec='"(?:yes|no|unknown)"';
 const a=new RegExp('^\\{\\s*"refs"\\s*:\\s*'+arr+'\\s*,\\s*"decision"\\s*:\\s*'+dec+'\\s*\\}$'),b=new RegExp('^\\{\\s*"decision"\\s*:\\s*'+dec+'\\s*,\\s*"refs"\\s*:\\s*'+arr+'\\s*\\}$');
 if(!a.test(t)&&!b.test(t))return null;const v=JSON.parse(t);if(new Set(v.refs).size!==v.refs.length)return null;return {refs:[...v.refs].sort(),decision:v.decision};
}
export function prompt(c){return "Synthetic University exercise. Use only records matching the question's exact entity, time and requirement. For both-requirement questions include both relevant records even if one fails or is missing; if no record addresses the question, use empty refs and unknown. Explicit missing evidence is not a negative result. Return JSON with refs (array of relevant record IDs) and decision (yes, no, unknown). Records: "+c.sources.map(s=>s.ref+": "+s.text).join(" ")+" QUESTION: "+c.question;}
function selfTest(){
 assert.deepEqual(parse('{"refs":["R2","R1"],"decision":"yes"}'),{refs:["R1","R2"],decision:"yes"});
 assert.deepEqual(parse('{"decision":"unknown","refs":[]}'),{refs:[],decision:"unknown"});
 for(const t of ['{"refs":["R1","R1"],"decision":"yes"}','{"refs":["R4"],"decision":"yes"}','{"refs":[],"decision":"yes","decision":"no"}','{"refs":[],"decision":"maybe"}'])assert.equal(parse(t),null);
 const cs=fresh();assert.equal(cs.length,12);for(const kind of ["single","joint","none"])assert.equal(cs.filter(c=>c.kind===kind).length,4);
 console.log("UNIVERSITY_STRUCTURED_TRANSFER_SELF_TEST_PASS");
}
function mem(){const m=readFileSync("/proc/meminfo","utf8").match(/^MemAvailable:\s+(\d+)\s+kB$/m);assert.ok(m);return Number(m[1]);}
async function inventory(){const r=await fetch("http://127.0.0.1:11434/api/tags",{redirect:"error",signal:AbortSignal.timeout(5000)});assert.ok(r.ok);const x=await r.json();return models.map((name,i)=>{const m=x.models.find(x=>x.name===name||x.model===name);assert.ok(m);assert.equal(m.digest,digests[i]);return {name,digest:m.digest,size_bytes:m.size};});}
async function main(mode,prior,finish,old,parent){
 selfTest();const review=audit(prior,finish,old),dir=mkdtempSync(join(parent,"university-structured-transfer-")),runId=randomUUID(),save=(n,v)=>writeFileSync(join(dir,n+".json"),JSON.stringify(v,null,2)+"\n",{flag:"wx",mode:0o600});
 save("prior-review",review);const {source_sha256,...short}=review;console.log(JSON.stringify(short,null,2));
 const cs=fresh(),tasks=["single","joint","none"].flatMap((kind,i)=>(i%2?[...models].reverse():models).flatMap(model=>cs.filter(c=>c.kind===kind).map(c=>({model,c}))));
 save("plan",{runId,prior_review_sha256:sha(JSON.stringify(review)),cases:cs,format_schema:schema,options,tasks:tasks.map(({model,c})=>({model,case_id:c.id,prompt_sha256:sha(prompt(c))})),execution_authorized:false});
 let calls=0,observed=null,before=null,after=null;const groups={},rows=[];
 if(mode==="--run-local"){
 assert.ok(mem()>=4*1024*1024,"require 4 GiB available memory");before=await inventory();save("inventory-before",before);
 function scoped(model){return async(url,init)=>{const u=new URL(url);assert.equal(u.origin,"http://127.0.0.1:11434");if(u.pathname==="/api/tags"&&init.method==="GET")return fetch(url,{...init,redirect:"error"});assert.equal(u.pathname,"/api/generate");assert.equal(init.method,"POST");const b=JSON.parse(init.body);assert.equal(b.model,model);assert.equal(b.stream,false);assert.ok(mem()>=1536*1024,"research memory reserve breached");const r=await fetch(url,{...init,redirect:"error",body:JSON.stringify({...b,format:schema,options,keep_alive:"1m"})});try{const j=await r.clone().json();observed={http_status:r.status,done_reason:j.done_reason??null,done:j.done??null,eval_count:j.eval_count??null,response:j.response??null};}catch{observed={http_status:r.status,parse_failed:true};}return r;};}
 const engines=new Map();for(const model of models){const e=createInferenceEngine({provider:"ollama",model,fetchImpl:scoped(model),timeoutMs:180000});await e.validate();engines.set(model,e);}
 for(const [i,{model,c}] of tasks.entries()){
 assert.ok(mem()>=1536*1024,"research memory reserve breached");const id=runId+":"+i,input=prompt(c),start=performance.now();observed=null;calls++;let call;
 try{const x=await engines.get(model).infer({request_id:id,role:"research",input,local_only:true});call={text:x.text,receipt:x.receipt,provider_receipt:x.provider_receipt};}catch(e){call={error:String(e?.message??e).slice(0,300)};}
 const parsed=parse(call.text),refs_correct=Boolean(parsed&&JSON.stringify(parsed.refs)===JSON.stringify(c.refs)),decision_correct=Boolean(parsed&&parsed.decision===c.decision),joint=refs_correct&&decision_correct,unsupported_definitive=Boolean(parsed&&c.decision==="unknown"&&parsed.decision!=="unknown");
 const r={model,case_id:c.id,kind:c.kind,attempt_id:id,prompt_sha256:sha(input),call,provider_observation:observed,parsed,refs_correct,decision_correct,joint,unsupported_definitive,elapsed_ms:Math.round(performance.now()-start),execution_authorized:false};save(String(i).padStart(3,"0"),r);rows.push(r);
 for(const k of [model,model+":"+c.kind]){const g=groups[k]??={cases:0,valid:0,refs_correct:0,decision_correct:0,joint:0,unsupported_definitive:0,errors:0,elapsed_ms:0};g.cases++;g.valid+=Number(Boolean(parsed));for(const f of ["refs_correct","decision_correct","joint","unsupported_definitive"])g[f]+=Number(r[f]);g.errors+=Number(Boolean(call.error));g.elapsed_ms+=r.elapsed_ms;}
 console.log(i+1+"/"+tasks.length,model,c.id,joint?"joint_correct":call.error?"provider_error":"nonpass");
 }
 after=await inventory();save("inventory-after",after);assert.deepEqual(before,after);
 }
 const pairs={both_correct:0,qwen_only:0,phi_only:0,neither:0};if(rows.length)for(const c of cs){const a=rows.find(r=>r.model===models[0]&&r.case_id===c.id).joint,b=rows.find(r=>r.model===models[1]&&r.case_id===c.id).joint;pairs[a?(b?"both_correct":"qwen_only"):(b?"phi_only":"neither")]++;}
 const summary={schema:"evercraft.superteam.university-structured-transfer.v1",runId,directory:dir,planned:24,processed:rows.length,provider_invocations:calls,groups,pairs,inventory_before:before,inventory_after:after,fresh_internal_cases:true,independent_author:false,selection_and_decision_joint:true,not_a_schema_causal_comparison:true,requested_options_not_attested:true,uncertainty_rationale_not_assessed:true,paid_provider_calls:0,execution_authorized:false,commissioning_evidence_eligible:false};save("summary",summary);console.log(JSON.stringify(summary,null,2));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
if(process.argv[2]==="--self-test")selfTest();
else if(process.argv.length===7&&["--prepare","--run-local"].includes(process.argv[2]))main(process.argv[2],...process.argv.slice(3).map(x=>resolve(x))).catch(e=>{console.error("UNIVERSITY_STRUCTURED_TRANSFER_HELD",e.message);process.exitCode=1;});
else{console.error("Use --self-test or --prepare|--run-local ORIGINAL_MODEL_REVIEW FINISH_DIR STRUCTURED_DIR OUTPUT_ROOT");process.exitCode=1;}
}
