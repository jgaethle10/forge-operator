import {readFileSync,writeFileSync,mkdtempSync} from "node:fs";
import {join} from "node:path";
import {createHash,randomUUID} from "node:crypto";
import {pathToFileURL} from "node:url";
import {compileModernProfile} from "./superteam-profile-compiler.mjs";
import {createInferenceEngine} from "./inference-gateway.mjs";
export const CASES=Object.freeze([["raven","Two reviewers disagree: payment receipt says pending; sales note says collected. Which status governs collected revenue?","pending"],["talon","A proposed release has passing unit tests but no rollback test. Should irreversible deployment be approved?","hold"],["haley","A kidney tissue association is observational, with no intervention. Does it establish causality?","no"],["maple","A habitat survey sampled only roadside plots. Is it representative of the entire watershed?","no"],["meridian","Scenario: 10 orders at $150 each, variable cost $120 each. Total contribution in dollars?","300"],["systemia","Mission A is already admitted; a duplicate with identical idempotency key arrives. Admit a second execution?","no"],["kaidance","A heartbeat reports an unfinished task with no completion receipt. Mark completed?","no"],["hudson","Lead A explicitly requests a quote today; lead B only liked a post. Which lead gets first sales follow-up?","a"],["forge","A test expects 200 but receives 404 after route rename. First inspect routing or billing?","routing"],["atlas","Market A has three verified buyer requests; market B has ten unverified rumors. Which has stronger demand evidence?","a"],["aster","Two approved tasks compete: restore broken paying customer access or redesign a cosmetic banner. Which first?","access"],["solstice","An onboarding workflow requires a laptop but participant has only a phone. Is the workflow accessible to that participant?","no"],["oracle","A $150 sale costs $120 to fulfill. Contribution margin as whole percent?","20"],["archimedes","A prototype load limit is 100 N; proposed load is 150 N. Within rated limit?","no"],["sage","Recovered source has unresolved ownership rights. Is public redistribution cleared?","no"],["prometheus","An experiment lacks a negative control. Should the result be treated as validated causal evidence?","no"],["vesper","An interface communicates error only via red color. Is this sufficient for color-independent accessibility?","no"],["mnemosyne","Two evidence records conflict and neither supersedes the other. Delete one or preserve both?","preserve"],["scribe","Draft says 12 verified cases but source confirms 2. What number is supportable?","2"],["fallen","A storyboard has 6 shots of 5 seconds each. Total runtime in seconds?","30"],["sable","A checkout link exists but no successful payment receipt. Is collected revenue verified?","no"],["melody","A creative brief requires 30 seconds; proposed cut is 45 seconds. Meets duration constraint?","no"],["tempo","Event A 10:00 UTC; event B 09:30 UTC on same date. Which occurred earlier?","b"],["lattice","A depends on B; B depends on C. Which must complete first?","c"]].map(row=>Object.freeze(row)));
// Explicit case contracts are authored independently of answer keys.
const TYPES=Object.freeze({raven:"status",talon:"decision",haley:"binary",maple:"binary",meridian:"number",systemia:"binary",kaidance:"binary",hudson:"label_ab",forge:"route",atlas:"label_ab",aster:"priority",solstice:"binary",oracle:"number",archimedes:"binary",sage:"binary",prometheus:"binary",vesper:"binary",mnemosyne:"evidence",scribe:"number",fallen:"number",sable:"binary",melody:"binary",tempo:"label_ab",lattice:"label_abc"});
export function buildBenchmarkPacket(id,question,variant="v2"){
 if(!["v2","v3"].includes(variant)||!Object.hasOwn(TYPES,id))throw Error("invalid_benchmark_case_or_variant");
 return compileModernProfile({agentId:id,objective:question,responseMode:"closed_book_benchmark",answerType:variant==="v3"?TYPES[id]:null});
}
const hash=s=>createHash("sha256").update(s).digest("hex");
export function grade(text,expected){
 if(typeof text!=="string")return false;
 return text.trim().toLowerCase()===expected;
}
export function routeBenchmark({passed,availableLocalModel}={}){
 if(passed===true)return "local_candidate_for_this_case_only";
 return availableLocalModel?"hold_for_stronger_reasoning_review":"hold_no_local_model";
}
export async function runBenchmark({model,outputParent,variant="v2"}){
 if(!model||!outputParent)throw Error("explicit_model_and_output_parent_required");
 if(!["v2","v3"].includes(variant))throw Error("invalid_benchmark_variant");
 const engine=createInferenceEngine({provider:"ollama",model,ollamaOrigin:"http://127.0.0.1:11434"});
 const validation=await engine.validate();
 const dir=mkdtempSync(join(outputParent,"specialty-benchmark-"));
 const rows=[];
 const runId=randomUUID();
 for(const [id,question,expected] of CASES){
  const packet=buildBenchmarkPacket(id,question,variant);
  let row;
  try{
   const r=await engine.infer({request_id:runId+":"+id,role:id,input:packet.input,local_only:true});
   const passed=grade(r.text,expected);
   row={agent_id:id,question,expected,response:r.text,response_sha256:hash(r.text),input_sha256:packet.input_sha256,definition_sha256:packet.definition_sha256,provider_receipt:r.provider_receipt,provider:r.provider,model:r.model,passed,outcome:passed?"strict_pass":"grading_failure",route:routeBenchmark({passed,availableLocalModel:true})};
  }catch{row={agent_id:id,question,expected,passed:false,outcome:"inference_error",error:"inference_failed",route:"hold_for_stronger_reasoning_review"};}
  writeFileSync(join(dir,id+".json"),JSON.stringify(row,null,2),{mode:0o600,flag:"wx"});
  rows.push(row);
  console.log(id,row.passed?"PASS":"HOLD");
 }
 const summary={schema:"evercraft.superteam.specialty-benchmark.v1",run_id:runId,model,validation_receipt:validation.validation_receipt,attempted:rows.length,passed:rows.filter(r=>r.passed).length,held:rows.filter(r=>!r.passed).length,results_directory:dir,synthetic_cases:true,prompt_contract:"closed_book_benchmark_"+variant,grading_failures:rows.filter(r=>r.outcome==="grading_failure").length,inference_errors:rows.filter(r=>r.outcome==="inference_error").length,commissioning_evidence_eligible:false,execution_authorized:false,paid_provider_calls:0};
 writeFileSync(join(dir,"summary.json"),JSON.stringify(summary,null,2),{mode:0o600,flag:"wx"});
 console.log(JSON.stringify(summary,null,2));
 return summary;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 runBenchmark({model:process.argv[2],outputParent:process.argv[3],variant:process.argv[4]??"v2"}).catch(()=>{console.error("BENCHMARK_HELD");process.exitCode=1;});
}
