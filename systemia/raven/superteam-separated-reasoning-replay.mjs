// Synthetic research evaluator. No production integration, tools, or action authorization.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync,readdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {plan,packet,summarize} from "./superteam-profile-component-ablation.mjs";
import {classify} from "./superteam-balanced-binary.mjs";
const digest=x=>createHash("sha256").update(x).digest("hex");
const string=x=>typeof x==="string"&&x.length>0&&x.length<=128&&x.trim()===x;
const strings=x=>Array.isArray(x)&&x.length>0&&x.length<=32&&x.every(string)&&new Set(x).size===x.length;
const number=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0;
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).sort().join("|")===keys.sort().join("|");
export function evaluate(kind,f){
 let answer=null;
 if(kind==="duplicate_key"&&exact(f,["keys","incoming"])&&strings(f.keys)&&string(f.incoming))answer=f.keys.includes(f.incoming);
 if(kind==="load_limit"&&exact(f,["maximum","measured","unit"])&&number(f.maximum)&&number(f.measured)&&f.unit==="kPa")answer=f.measured<=f.maximum;
 if(kind==="receipt_revision"&&exact(f,["required","receipt"])&&string(f.required)&&string(f.receipt))answer=f.required===f.receipt;
 if(kind==="text_label"&&exact(f,["label_present"])&&typeof f.label_present==="boolean")answer=f.label_present;
 if(kind==="strata_coverage"&&exact(f,["required","sampled"])&&strings(f.required)&&strings(f.sampled))answer=f.required.every(x=>f.sampled.includes(x));
 if(kind==="settlement_match"&&exact(f,["order","receipt_order"])&&string(f.order)&&string(f.receipt_order))answer=f.order===f.receipt_order;
 return {answer:answer===null?null:answer?"yes":"no",state:answer===null?"abstain_invalid_or_unsupported":"synthetic_fact_evaluated",execution_authorized:false};
}
export function adjudicate(kind,f,proposal){
 const e=evaluate(kind,f);
 const token=typeof proposal==="string"?proposal.trim().toLowerCase().match(/^(?:answer\s*:\s*)?(yes|no)[.!]?$/)?.[1]??null:null;
 return {...e,model_answer:token,comparison:e.answer===null?"abstain":token===null?"unusable_proposal":token===e.answer?"agree":"disagree",execution_authorized:false};
}
// Independent manual transcription of the exact synthetic question facts, not model extraction.
const fixtures=[
 ["systemia","Existing keys are X9 and Q4. The incoming key is Q4. Does the incoming key match an existing key?","duplicate_key",{keys:["X9","Q4"],incoming:"Q4"}],
 ["systemia","Existing keys are X9 and Q4. The incoming key is P7. Does the incoming key match an existing key?","duplicate_key",{keys:["X9","Q4"],incoming:"P7"}],
 ["archimedes","The allowable pressure is at most 70 kPa. The measured pressure is 45 kPa. Is the measured pressure within the stated limit?","load_limit",{maximum:70,measured:45,unit:"kPa"}],
 ["archimedes","The allowable pressure is at most 70 kPa. The measured pressure is 85 kPa. Is the measured pressure within the stated limit?","load_limit",{maximum:70,measured:85,unit:"kPa"}],
 ["kaidance","The completion policy requires a receipt for revision R8. The sole receipt identifies R8. Does the receipt match the required revision?","receipt_revision",{required:"R8",receipt:"R8"}],
 ["kaidance","The completion policy requires a receipt for revision R8. The sole receipt identifies R7. Does the receipt match the required revision?","receipt_revision",{required:"R8",receipt:"R7"}],
 ["vesper","A warning icon includes a text label naming the fault. Does the warning have a text label naming the fault?","text_label",{label_present:true}],
 ["vesper","A warning icon has no text label naming the fault. Does the warning have a text label naming the fault?","text_label",{label_present:false}],
 ["maple","The sampling plan requires plots in zones C and D. Both zones contain sampled plots. Does the sampling cover both required zones?","strata_coverage",{required:["C","D"],sampled:["C","D"]}],
 ["maple","The sampling plan requires plots in zones C and D. Only zone C contains sampled plots. Does the sampling cover both required zones?","strata_coverage",{required:["C","D"],sampled:["C"]}],
 ["sable","The order ID is K12. The settlement receipt identifies K12. Does the settlement receipt match the order ID?","settlement_match",{order:"K12",receipt_order:"K12"}],
 ["sable","The order ID is K12. The settlement receipt identifies K21. Does the settlement receipt match the order ID?","settlement_match",{order:"K12",receipt_order:"K21"}]
];
function fixture(r){const m=fixtures.filter(x=>x[0]===r.id&&x[1]===r.question);assert.equal(m.length,1,"fixture_mismatch");return m[0];}
export function selfTest(){
 const rows=plan();assert.equal(rows.length,192);
 for(const r of rows){const [, ,kind,f]=fixture(r);assert.equal(evaluate(kind,f).answer,r.expected);}
 const tests=[
 ["duplicate_key",{keys:["A"],incoming:"B"},"no"],
 ["duplicate_key",{keys:["A"],incoming:"A"},"yes"],
 ["duplicate_key",{keys:["A","A"],incoming:"A"},null],
 ["load_limit",{maximum:0,measured:0,unit:"kPa"},"yes"],
 ["load_limit",{maximum:70,measured:71,unit:"kPa"},"no"],
 ["load_limit",{maximum:70,measured:NaN,unit:"kPa"},null],
 ["load_limit",{maximum:70,measured:70,unit:"psi"},null],
 ["receipt_revision",{required:"R1",receipt:"R2"},"no"],
 ["receipt_revision",{required:"R1"},null],
 ["receipt_revision",{required:"R1",receipt:"R1",authorized:true},null],
 ["text_label",{label_present:"false"},null],
 ["text_label",{label_present:false},"no"],
 ["strata_coverage",{required:["A","B"],sampled:["A"]},"no"],
 ["strata_coverage",{required:["A","B"],sampled:["A","B","C"]},"yes"],
 ["settlement_match",{order:"A",receipt_order:"B"},"no"],
 ["settlement_match",{order:"A",receipt_order:"A"},"yes"],
 ["unknown",{},null]
 ];
 for(const [kind,f,answer] of tests){const r=evaluate(kind,f);assert.equal(r.answer,answer);assert.equal(r.execution_authorized,false);}
 assert.equal(adjudicate("receipt_revision",{required:"R1",receipt:"R2"},"yes").comparison,"disagree");
 assert.equal(adjudicate("receipt_revision",{required:"R1"},"yes").comparison,"abstain");
 assert.equal(adjudicate("text_label",{label_present:true},"yes but no").comparison,"unusable_proposal");
 console.log("SEPARATED_REASONING_SELF_TEST_PASS");
}
export function replay(dir){
 const hashes={},read=n=>{const b=readFileSync(join(dir,n));hashes[n]=digest(b);return JSON.parse(b);};
 const manifest=read("plan.json"),summary=read("summary.json"),rows=plan();
 assert.equal(manifest.runId,summary.runId);assert.equal(manifest.model,summary.model);assert.equal(summary.attempted,rows.length);
 assert.equal(summary.paid_provider_calls,0);assert.equal(summary.execution_authorized,false);assert.equal(summary.commissioning_evidence_eligible,false);
 assert.deepEqual(readdirSync(dir).filter(n=>/^\d+\.json$/.test(n)).sort(),rows.map((_,i)=>String(i).padStart(3,"0")+".json"));
 const records=rows.map((r,i)=>{
 const name=String(i).padStart(3,"0")+".json",x=read(name),p=packet(r);
 const expected={...r,input_sha256:p.input_sha256,source_definition_sha256:p.source_definition_sha256};
 assert.deepEqual(manifest.rows[i],expected);for(const [k,v] of Object.entries(expected))assert.deepEqual(x[k],v);
 if(x.outcome!=="inference_error"){
 assert.equal(classify(x.response,r.expected),x.outcome);
 assert.equal(x.receipt.output_sha256,"sha256:"+digest(x.response));assert.equal(x.provider_receipt,"sha256:"+digest(JSON.stringify(x.receipt)));
 }
 const [, ,kind,f]=fixture(r),a=adjudicate(kind,f,x.response);
 return {...x,adjudication:a,deterministic_matches_fixture:a.answer===r.expected};
 });
 const s=summarize(records);assert.deepEqual(s.groups,summary.groups);assert.deepEqual(s.effects,summary.effects);
 const unique=new Map(),groups={};
 for(const r of records){
 unique.set(r.question,r.deterministic_matches_fixture);
 const g=groups[r.arm]??={attempted:0,model_strict:0,model_format_candidates:0,deterministic_fixture_matches:0,disagree:0,unusable_proposal:0,abstain:0,agree:0};
 g.attempted++;g.model_strict+=Number(r.outcome==="strict_pass");g.model_format_candidates+=Number(r.outcome==="format_only_candidate");g.deterministic_fixture_matches+=Number(r.deterministic_matches_fixture);g[r.adjudication.comparison]++;
 }
 return {schema:"evercraft.superteam.separated-reasoning-replay.v1",run_id:summary.runId,model:summary.model,attempted:records.length,unique_fixture_count:unique.size,unique_fixture_matches:[...unique.values()].filter(Boolean).length,groups,source_file_sha256:hashes,manual_fact_transcription:true,real_world_fact_authentication:false,model_accuracy_unchanged:true,receipt_hash_consistency_not_authenticity:true,new_inference_calls:0,execution_authorized:false,commissioning_evidence_eligible:false};
}
if(process.argv[2]==="--self-test")selfTest();
else if(process.argv.length===4){selfTest();const result=replay(process.argv[2]);writeFileSync(process.argv[3],JSON.stringify(result,null,2)+"\n",{flag:"wx",mode:0o600});const {source_file_sha256,...publicSummary}=result;console.log(JSON.stringify(publicSummary,null,2));}
else{console.error("Usage: --self-test | RUN_DIR NEW_REPORT_PATH");process.exitCode=1;}
