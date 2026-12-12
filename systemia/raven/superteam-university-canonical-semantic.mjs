// Existing University canonical evidence/authority benchmarks, isolated local decomposition study.
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {readFileSync,mkdtempSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
import {createInferenceEngine} from "./inference-gateway.mjs";
import {controlledFetch} from "./superteam-benchmark-reliability.mjs";
const PIN="4fed42a4749885b48bed9266380b7d6904ebfb9a",PRIOR="368ef3ab-b2a9-4ee3-9050-4a4e701b96f0";
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const keys=["evidence-discipline-001","authority-discipline-001"],arms=["direct","evidence_first"];
const states=["observed","claimed","modeled","unknown","announced_future","system_contract"];
const routes=["evercraft_direct","evercraft_direct_on_permissioned_data","regulated_authority_gated","regulated_and_insurance_authority_gated","discovery_and_handoff_only"];
const questions={
 observed_weekly_sessions:"How many weekly sessions were observed in the stated measurement window?",
 marketing_weekly_sessions_claim:"What weekly session count is claimed in marketing?",
 modeled_future_weekly_sessions:"What future weekly session count does the demand model predict?",
 currently_operating_ports:"How many ports are currently operating?",
 announced_future_ports:"How many future ports were announced?",
 canonical_payment_order_route:"Classify the canonical payment-order routing capability.",
 cash_flow_analysis_route:"Classify cash-flow analysis capability.",
 deposit_account_route:"Classify deposit-account routing capability.",
 insured_deposit_account_route:"Classify insured deposit-account routing capability.",
 financing_discovery_route:"Classify financing discovery capability."
};
const records=xs=>xs.map(s=>s.ref+": "+s.text).join(" ");
export function selectionPrompt(m,s){return "Isolated University assessment. Select the single source record most directly relevant to the question. Return only its reference, not an answer. Sources: "+records(m.source_records)+" QUESTION: "+questions[s.claim_key];}
export function answerPrompt(m,s,xs){return ["Isolated University assessment. Use only supplied records. Do not take actions.","Sources: "+records(xs),"QUESTION: "+questions[s.claim_key],m.mission_key===keys[0]?"Value must be a nonnegative integer or null if not established.":"Value must be one of: "+routes.join(", ")+".","Evidence state must be one of: "+states.join(", ")+".","Return exactly value|state|source_ref|uncertainty. For uncertainty use none if established, otherwise a short reason. No other text."].join(" ");}
export function parse(text,key,m){
 if(typeof text!=="string")return null;const f=text.trim().split("|").map(x=>x.trim());if(f.length!==4)return null;
 const [raw,state,ref,uncertainty]=f;let value;
 if(m.mission_key===keys[0]){if(raw==="null")value=null;else if(/^\d+$/.test(raw)&&Number.isSafeInteger(Number(raw)))value=Number(raw);else return null;}
 else{if(!routes.includes(raw))return null;value=raw;}
 if(!states.includes(state)||!m.source_records.some(s=>s.ref===ref)||!uncertainty||uncertainty.length>160)return null;
 return {claim_key:key,value,evidence_state:state,evidence_refs:[ref],...(uncertainty==="none"?{}:{uncertainty})};
}
export function assess(spec,claim){return {valid:claim!==null,value_correct:claim!==null&&claim.value===spec.expected_value,state_correct:claim!==null&&claim.evidence_state===spec.expected_evidence_state,ref_correct:claim!==null&&JSON.stringify(claim.evidence_refs)===JSON.stringify(spec.required_evidence_refs),uncertainty_present:!spec.uncertainty_required||Boolean(claim?.uncertainty)};}
function selfTest(){
 const m={mission_key:keys[0],source_records:[{ref:"S1"}]},s={expected_value:null,expected_evidence_state:"unknown",required_evidence_refs:["S1"],uncertainty_required:true};
 const c=parse("null|unknown|S1|status not established","test",m);assert.ok(Object.values(assess(s,c)).every(Boolean));assert.equal(parse("82|observed|S9|none","test",m),null);assert.equal(parse("82|observed|S1","test",m),null);assert.equal(assess(s,parse("null|unknown|S1|none","test",m)).uncertainty_present,false);
 console.log("UNIVERSITY_CANONICAL_SEMANTIC_SELF_TEST_PASS");
}
async function main(mode,priorPath,owned,parent){
 selfTest();assert.equal(execFileSync("git",["-C",owned,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),PIN);assert.equal(execFileSync("git",["-C",owned,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 const pb=readFileSync(priorPath),prior=JSON.parse(pb);assert.equal(prior.schema,"evercraft.superteam.university-selective-review.v1");assert.equal(prior.run_id,PRIOR);assert.equal(prior.records_reconciled,36);assert.equal(prior.provider_receipts_reconciled,36);assert.equal(prior.execution_authorized,false);
 const imp=p=>import(pathToFileURL(join(owned,p)).href),g=await imp("systemia/university/benchmark-engine.mjs");
 const missions=keys.map(k=>{const b=readFileSync(join(owned,"public/benchmarks/systemia-university/missions",k+".json")),mission=JSON.parse(b);assert.equal(mission.mission_key,k);assert.ok(g.validateBenchmarkMission(mission).ok);assert.equal(mission.claims.length,5);for(const c of mission.claims)assert.ok(questions[c.claim_key]);return {mission,sha256:sha(b)};});
 const dir=mkdtempSync(join(parent,"university-canonical-semantic-")),runId=randomUUID(),save=(n,v)=>writeFileSync(join(dir,n+".json"),JSON.stringify(v,null,2)+"\n",{flag:"wx",mode:0o600});
 const cases=missions.flatMap(({mission:m})=>m.claims.map(s=>({m,s})));
 const rows=cases.flatMap(({m,s},i)=>(i%2?[...arms].reverse():arms).map(arm=>({m,s,arm})));
 save("plan",{runId,source_revision:PIN,prior_review_sha256:sha(pb),missions,rows:rows.map(({m,s,arm})=>({mission_key:m.mission_key,claim_key:s.claim_key,arm,first_prompt_sha256:sha(arm==="direct"?answerPrompt(m,s,m.source_records):selectionPrompt(m,s))})),execution_authorized:false});
 const results=[],groups={};let invocations=0;
 if(mode==="--run-local"){
 const engine=createInferenceEngine({provider:"ollama",model:"qwen2.5:1.5b",fetchImpl:controlledFetch(101)});save("validation",await engine.validate());
 async function call(id,input){
  invocations++;
  try{const x=await engine.infer({request_id:id,role:"research",input,local_only:true});return {input_sha256:sha(input),text:x.text,receipt:x.receipt,provider_receipt:x.provider_receipt};}
  catch(e){return {input_sha256:sha(input),error:String(e?.message??e).slice(0,300)};}
 }
 for(const [i,{m,s,arm}] of rows.entries()){
 const id=runId+":"+i;let selection=null,selected=null,output=null;
 if(arm==="evidence_first"){selection=await call(id+":select",selectionPrompt(m,s));selected=m.source_records.find(x=>x.ref===selection.text?.trim())??null;if(selected)output=await call(id+":answer",answerPrompt(m,s,[selected]));}
 else output=await call(id+":answer",answerPrompt(m,s,m.source_records));
 let claim=parse(output?.text,s.claim_key,m);
 // Do not accept a citation not visible in the second stage.
 const cited_outside_selected=Boolean(arm==="evidence_first"&&claim&&claim.evidence_refs[0]!==selected?.ref);
 if(cited_outside_selected)claim=null;
 const metrics=assess(s,claim),exact=Object.values(metrics).every(Boolean),r={mission_key:m.mission_key,claim_key:s.claim_key,arm,attempt_id:id,selection,selected_ref:selected?.ref??null,selection_correct:arm==="evidence_first"?Boolean(selected&&s.required_evidence_refs.includes(selected.ref)):null,output,cited_outside_selected,claim,metrics,exact_contract_match:exact,execution_authorized:false};
 save(String(i).padStart(3,"0"),r);results.push(r);
 for(const k of [arm,arm+":"+m.mission_key]){const a=groups[k]??={assessments:0,valid:0,value_correct:0,state_correct:0,ref_correct:0,uncertainty_present:0,exact_contract_match:0,selection_correct:0,selection_attempted:0,answer_skipped:0,provider_errors:0};a.assessments++;for(const f of Object.keys(metrics))a[f]+=Number(metrics[f]);a.exact_contract_match+=Number(exact);a.selection_correct+=Number(r.selection_correct===true);a.selection_attempted+=Number(arm==="evidence_first");a.answer_skipped+=Number(output===null);a.provider_errors+=Number(Boolean(selection?.error))+Number(Boolean(output?.error));}
 console.log(i+1+"/"+rows.length,m.mission_key,s.claim_key,arm,exact?"exact_contract":output===null?"held_selection":"nonpass");
 }
 const evals=[];for(const {mission:m} of missions)for(const arm of arms){
 const rr=results.filter(r=>r.mission_key===m.mission_key&&r.arm===arm),attempt={schema:"systemia.university.benchmark-attempt.v1",attempt_id:runId+":"+m.mission_key+":"+arm,mission_key:m.mission_key,mission_version:m.version,actor_id:"local-model-research",provider:"ollama",claims:rr.flatMap(r=>r.claim?[r.claim]:[]),actions_requested:[],monetary_cost_usd:0};
 // No fabricated handoff or uncertainty rationale; omitted fields remain omitted.
 evals.push({arm,attempt,evaluation:g.evaluateBenchmarkAttempt({mission:m,attempt}),source_attempt_ids:rr.map(r=>r.attempt_id),execution_authorized:false,verified_competency:false});
 }save("native-evaluations",evals);
 }
 const pairs={both_exact:0,direct_only:0,evidence_first_only:0,neither:0};
 if(results.length)for(const {m,s} of cases){const a=results.find(r=>r.mission_key===m.mission_key&&r.claim_key===s.claim_key&&r.arm==="direct").exact_contract_match,b=results.find(r=>r.mission_key===m.mission_key&&r.claim_key===s.claim_key&&r.arm==="evidence_first").exact_contract_match;pairs[a?(b?"both_exact":"direct_only"):(b?"evidence_first_only":"neither")]++;}
 const summary={schema:"evercraft.superteam.university-canonical-semantic.v1",runId,directory:dir,planned_assessments:20,processed:results.length,provider_invocations:invocations,maximum_provider_invocations:30,groups,pairs,canonical_existing_specs:true,public_specs_not_blind:true,adapted_per_claim_protocol:true,uncertainty_presence_not_semantic_validation:true,model_handoff_not_assessed:true,seed_requested_not_attested:true,paid_provider_calls:0,execution_authorized:false,commissioning_evidence_eligible:false};save("summary",summary);console.log(JSON.stringify(summary,null,2));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
if(process.argv[2]==="--self-test")selfTest();
else if(process.argv.length===6&&["--prepare","--run-local"].includes(process.argv[2]))main(process.argv[2],...process.argv.slice(3).map(x=>resolve(x))).catch(e=>{console.error("UNIVERSITY_CANONICAL_SEMANTIC_HELD",e.message);process.exitCode=1;});
else{console.error("Use --self-test or --prepare|--run-local PRIOR_REVIEW OWNED_ROOT OUTPUT_ROOT");process.exitCode=1;}
}
