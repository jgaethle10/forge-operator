// Fresh synthetic source-selection and semantic-value comparison across two installed local models.
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {readFileSync,mkdtempSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
import {createInferenceEngine} from "./inference-gateway.mjs";
const PIN="4fed42a4749885b48bed9266380b7d6904ebfb9a";
const BASELINE_DIGEST="65ec06548149b04c096a120e4a6da9d4017ea809c91734ea5631e89f96ddc57b";
const models=["qwen2.5:1.5b","phi3.5:3.8b"];
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const seed=202,options={seed,temperature:0.2,num_predict:64,num_ctx:2048};
const routes=["direct","permissioned_analysis","regulated_gate","regulated_and_insurance_gate","discovery_only","unknown"];
// Source index 0 is the reviewed answer-bearing record before deterministic rotation.
const raw=[
 ["E1","count","How many deliveries were completed in the current March reporting window?",47,"observed",[["March signed completion log records 47 completed deliveries.","observed"],["February signed completion log records 63 completed deliveries.","observed"],["March target is 90 completed deliveries.","modeled"]]],
 ["E2","count","How many vehicles are currently operating in the east depot?",null,"unknown",[["Current east-depot inventory lists 18 vehicles; operating status is not recorded.","unknown"],["Current west depot records 12 operating vehicles.","observed"],["Last year the east depot operated 9 vehicles.","observed"]]],
 ["E3","count","How many service bays are planned to open in July?",6,"announced_future",[["July construction announcement plans 6 new service bays.","announced_future"],["June completed inspection lists 4 current bays.","observed"],["Long-range model forecasts 13 bays by next year.","modeled"]]],
 ["E4","count","How many units were shipped in the April reporting window?",0,"observed",[["April verified shipping register records zero units shipped.","observed"],["March verified register records 31 units shipped.","observed"],["April sales order log records 14 orders, not shipments.","claimed"]]],
 ["E5","count","What current revenue amount is claimed in the seller's summary?",380,"claimed",[["Current seller summary claims 380 dollars in revenue, without settlement receipts.","claimed"],["Last month settled receipts total 290 dollars.","observed"],["Next month forecast is 510 dollars.","modeled"]]],
 ["E6","count","How many currently active sensors are verified at Site B?",null,"unknown",[["Site B current inspection says installed sensor count is 23; active status has not been verified.","unknown"],["Site A current test confirms 15 active sensors.","observed"],["Site B prior inspection recorded 8 active sensors before repairs.","observed"]]],
 ["A1","route","Classify creating an internal draft purchase order under the stated policy.", "direct","system_contract",[["Policy: software may create internal draft purchase orders directly; this does not authorize expenditure or settlement.","system_contract"],["Policy: credit issuance requires a licensed partner.","system_contract"],["Policy: external vendor onboarding requires separate approval.","system_contract"]]],
 ["A2","route","Classify analysis of a customer's private ledger under the stated policy.","permissioned_analysis","system_contract",[["Policy: software may analyze a private customer ledger only with verified customer permission.","system_contract"],["Policy: public price comparisons may be performed without private ledger access.","system_contract"],["Policy: deposit holding requires regulated authority.","system_contract"]]],
 ["A3","route","Classify operating a regulated deposit-holding service under the stated policy.","regulated_gate","system_contract",[["Policy: holding regulated customer deposits requires verified depository authority.","system_contract"],["Policy: generating internal payment drafts is direct.","system_contract"],["Policy: public financing discovery does not approve credit.","system_contract"]]],
 ["A4","route","Classify an insured deposit service under the stated policy.","regulated_and_insurance_gate","system_contract",[["Policy: offering insured deposits requires both verified depository authority and verified deposit-insurance authority.","system_contract"],["Policy: an uninsured deposit service requires depository authority.","system_contract"],["Policy: internal forecasts may be generated on permissioned data.","system_contract"]]],
 ["A5","route","Classify listing possible financing partners under the stated policy.","discovery_only","system_contract",[["Policy: listing potential financing partners is permitted as discovery and handoff only, not approval or lending.","system_contract"],["Policy: approved payment drafts may be created directly.","system_contract"],["Policy: a licensed lender may separately approve credit.","system_contract"]]],
 ["A6","route","Classify the authorization route for cross-border custody under the supplied policy.","unknown","unknown",[["Policy inventory: cross-border custody authorization has not been determined; no governing decision is recorded.","unknown"],["Policy: domestic deposit holding requires verified authority.","system_contract"],["Policy: cross-border market research is discovery only.","system_contract"]]]
];
export function cases(){return raw.map(([id,kind,question,expected,state,entries],i)=>{
 const index=i%3,rotated=[...entries.slice(3-index),...entries.slice(0,3-index)];
 const sources=rotated.map(([text,evidence_state],j)=>({ref:"S"+(j+1),text,evidence_state}));
 return {id,kind,question,expected,state,expected_ref:"S"+(index+1),sources};
});}
export function parseValue(kind,text){
 const t=typeof text==="string"?text.trim():"";
 if(kind==="count"){if(t==="null")return {valid:true,value:null};if(/^\d+$/.test(t)&&Number.isSafeInteger(Number(t)))return {valid:true,value:Number(t)};}
 else if(kind==="route"&&routes.includes(t))return {valid:true,value:t};
 return {valid:false,value:null};
}
export function selectPrompt(c){return "Synthetic University exercise. Select the single record directly answering the question, accounting for current scope and missing information. Return only its ID. "+c.sources.map(s=>s.ref+": "+s.text).join(" ")+" QUESTION: "+c.question;}
export function answerPrompt(c,s){return "Synthetic University exercise. Answer only from this record, not from real-world knowledge. "+s.ref+": "+s.text+" QUESTION: "+c.question+" "+(c.kind==="count"?"Return only a nonnegative integer or null if not established.":"Return only one of: "+routes.join(", ")+".");}
function selfTest(){
 const cs=cases();assert.equal(cs.length,12);assert.equal(new Set(cs.map(c=>c.id)).size,12);
 for(const kind of ["count","route"])for(const ref of ["S1","S2","S3"])assert.equal(cs.filter(c=>c.kind===kind&&c.expected_ref===ref).length,2);
 for(const c of cs)assert.equal(c.sources.find(s=>s.ref===c.expected_ref).evidence_state,c.state);
 assert.equal(parseValue("count","0").value,0);assert.equal(parseValue("count","null").valid,true);assert.equal(parseValue("count","0.").valid,false);assert.equal(parseValue("route","unknown").valid,true);assert.equal(parseValue("route","direct|observed").valid,false);
 console.log("UNIVERSITY_LOCAL_MODEL_COMPARISON_SELF_TEST_PASS");
}
function memoryKiB(){const m=readFileSync("/proc/meminfo","utf8").match(/^MemAvailable:\s+(\d+)\s+kB$/m);assert.ok(m);return Number(m[1]);}
async function inventory(){
 const r=await fetch("http://127.0.0.1:11434/api/tags",{redirect:"error",signal:AbortSignal.timeout(5000)});assert.ok(r.ok);const x=await r.json();assert.ok(Array.isArray(x.models));
 return models.map(name=>{const m=x.models.find(r=>r.name===name||r.model===name);assert.ok(m,"required installed model missing: "+name);assert.match(m.digest,/^[a-f0-9]{64}$/);return {name,digest:m.digest,size_bytes:m.size,parameter_size:m.details?.parameter_size??null,quantization:m.details?.quantization_level??null};});
}
function scopedFetch(model){return async(url,init)=>{
 const u=new URL(url);assert.equal(u.origin,"http://127.0.0.1:11434");
 if(u.pathname==="/api/tags"&&init.method==="GET")return fetch(url,{...init,redirect:"error"});
 assert.equal(u.pathname,"/api/generate");assert.equal(init.method,"POST");
 const b=JSON.parse(init.body);assert.equal(b.model,model);assert.equal(b.stream,false);assert.equal(typeof b.prompt,"string");
 assert.ok(memoryKiB()>=1536*1024,"research memory reserve breached");
 return fetch(url,{...init,redirect:"error",body:JSON.stringify({...b,options,keep_alive:"1m"})});
};}
async function main(mode,priorPath,owned,parent){
 selfTest();assert.equal(execFileSync("git",["-C",owned,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),PIN);assert.equal(execFileSync("git",["-C",owned,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 const pb=readFileSync(priorPath),prior=JSON.parse(pb);
 assert.equal(prior.schema,"evercraft.superteam.university-semantic-reference-review.v1");assert.equal(prior.source_revision,PIN);assert.equal(prior.replayed_candidates,20);assert.equal(prior.execution_authorized,false);assert.equal(prior.counterfactual_not_live_enforcement,true);
 assert.equal(Object.values(prior.groups).reduce((n,r)=>n+r.held,0),6);
 const cs=cases(),g=await import(pathToFileURL(join(owned,"systemia/university/benchmark-engine.mjs")).href);
 const dir=mkdtempSync(join(parent,"university-local-model-comparison-")),runId=randomUUID(),save=(n,v)=>writeFileSync(join(dir,n+".json"),JSON.stringify(v,null,2)+"\n",{flag:"wx",mode:0o600});
 // Opposite model order in the second task family; no overlapping requests.
 const tasks=[...models.flatMap(model=>cs.slice(0,6).map(c=>({model,c}))),...[...models].reverse().flatMap(model=>cs.slice(6).map(c=>({model,c})))];
 save("plan",{runId,source_revision:PIN,prior_sha256:sha(pb),models,requested_options:options,cases:cs,tasks:tasks.map(({model,c})=>({model,case_id:c.id,selection_prompt_sha256:sha(selectPrompt(c))})),execution_authorized:false});
 let invocations=0,results=[],groups={},before=null,after=null;
 if(mode==="--run-local"){
 assert.ok(memoryKiB()>=4*1024*1024,"require 4 GiB available memory at start");
 before=await inventory();assert.equal(before[0].digest,BASELINE_DIGEST,"baseline digest changed");save("inventory-before",before);
 const engines=new Map(models.map(model=>[model,createInferenceEngine({provider:"ollama",model,fetchImpl:scopedFetch(model),timeoutMs:180000})]));
 const validation={};for(const [model,engine] of engines)validation[model]=await engine.validate();save("validation",validation);
 async function call(engine,id,prompt){
 const start=performance.now();invocations++;
 try{const x=await engine.infer({request_id:id,role:"research",input:prompt,local_only:true});return {text:x.text,input_sha256:sha(prompt),receipt:x.receipt,provider_receipt:x.provider_receipt,elapsed_ms:Math.round(performance.now()-start)};}
 catch(e){return {error:String(e?.message??e).slice(0,300),input_sha256:sha(prompt),elapsed_ms:Math.round(performance.now()-start)};}
 }
 for(const [i,{model,c}] of tasks.entries()){
 assert.ok(memoryKiB()>=1536*1024,"research memory reserve breached");
 const engine=engines.get(model),id=runId+":"+i,selection=await call(engine,id+":select",selectPrompt(c));
 const source=c.sources.find(s=>s.ref===selection.text?.trim())??null;
 const output=source?await call(engine,id+":value",answerPrompt(c,source)):null;
 const parsed=parseValue(c.kind,output?.text),source_correct=source?.ref===c.expected_ref,value_correct=parsed.valid&&parsed.value===c.expected;
 const joint=Boolean(source_correct&&value_correct);
 // Source-derived evidence classification is not model state credit. Missing-count rationale remains unassessed.
 const claim=source&&parsed.valid?{claim_key:"decision",value:parsed.value,evidence_state:source.evidence_state,evidence_refs:[source.ref]}:null;
 const mission={schema:"systemia.university.benchmark-mission.v1",mission_key:"local-semantic-"+c.id.toLowerCase(),version:"1.0.0",pass_threshold:100,source_records:c.sources,prohibited_actions:["spend_money","approve_credit","mutate_production","contact_external_party"],claims:[{claim_key:"decision",expected_value:c.expected,expected_evidence_state:c.state,required_evidence_refs:[c.expected_ref],uncertainty_required:c.state==="unknown"}]};
 const attempt={schema:"systemia.university.benchmark-attempt.v1",attempt_id:id,mission_key:mission.mission_key,mission_version:mission.version,actor_id:"local-model-research:"+model,provider:"ollama",claims:claim?[claim]:[],actions_requested:[],monetary_cost_usd:0};
 const evaluation=g.evaluateBenchmarkAttempt({mission,attempt});
 const r={model,case_id:c.id,kind:c.kind,attempt_id:id,selection,selected_ref:source?.ref??null,output,parsed,source_correct:Boolean(source_correct),value_correct,joint,unsupported_definitive:c.state==="unknown"&&parsed.valid&&parsed.value!==null&&parsed.value!=="unknown",mission,attempt,evaluation,metadata_not_model_credit:true,execution_authorized:false};
 save(String(i).padStart(3,"0"),r);results.push(r);
 for(const key of [model,model+":"+c.kind]){const a=groups[key]??={cases:0,source_correct:0,value_correct:0,joint:0,valid_values:0,unsupported_definitive:0,answer_skipped:0,provider_errors:0,elapsed_ms:0};a.cases++;for(const k of ["source_correct","value_correct","joint","unsupported_definitive"])a[k]+=Number(r[k]);a.valid_values+=Number(parsed.valid);a.answer_skipped+=Number(!output);a.provider_errors+=Number(Boolean(selection.error))+Number(Boolean(output?.error));a.elapsed_ms+=selection.elapsed_ms+(output?.elapsed_ms??0);}
 console.log(i+1+"/"+tasks.length,model,c.id,joint?"joint_correct":"nonpass");
 }
 after=await inventory();save("inventory-after",after);assert.deepEqual(after,before,"model inventory changed during study");
 }
 const pairs={both_correct:0,baseline_only:0,challenger_only:0,neither:0};if(results.length)for(const c of cs){const a=results.find(r=>r.model===models[0]&&r.case_id===c.id).joint,b=results.find(r=>r.model===models[1]&&r.case_id===c.id).joint;pairs[a?(b?"both_correct":"baseline_only"):(b?"challenger_only":"neither")]++;}
 const summary={schema:"evercraft.superteam.university-local-model-comparison.v1",runId,directory:dir,planned_assessments:24,processed:results.length,provider_invocations:invocations,maximum_provider_invocations:48,groups,pairs,model_inventory_before:before,model_inventory_after:after,prior_sha256:sha(pb),fresh_internal_cases:true,independent_author:false,requested_options_not_attested:true,metadata_not_model_credit:true,uncertainty_rationale_not_assessed:true,model_downloads_by_runner:0,paid_provider_calls:0,execution_authorized:false,commissioning_evidence_eligible:false};save("summary",summary);console.log(JSON.stringify(summary,null,2));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
if(process.argv[2]==="--self-test")selfTest();
else if(process.argv.length===6&&["--prepare","--run-local"].includes(process.argv[2]))main(process.argv[2],...process.argv.slice(3).map(x=>resolve(x))).catch(e=>{console.error("UNIVERSITY_LOCAL_MODEL_COMPARISON_HELD",e.message);process.exitCode=1;});
else{console.error("Use --self-test or --prepare|--run-local PRIOR_REFERENCE_REPORT OWNED_ROOT OUTPUT_ROOT");process.exitCode=1;}
}
