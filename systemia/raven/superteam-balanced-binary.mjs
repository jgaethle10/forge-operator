// Owner-invoked local research only. Synthetic fixtures; no memory, tools, dispatch or authority.
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {mkdtempSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {compileModernProfile} from "./superteam-profile-compiler.mjs";
import {createInferenceEngine} from "./inference-gateway.mjs";
import {controlledFetch,SEEDS} from "./superteam-benchmark-reliability.mjs";
import {grade} from "./superteam-specialty-benchmark.mjs";
const hash=s=>"sha256:"+createHash("sha256").update(s).digest("hex");
const genericOutput="OUTPUT: return only the short answer (yes/no, choice label, number, or requested word). Do not repeat the question, explain, cite sources, or propose next actions. No tools or external actions.";
const typedOutput="OUTPUT: yes or no. Return only the answer. No explanation, tools or external actions.";
// Matched counterfactuals. Both versions use the same question and differ only in the stated condition.
export const PAIRS=Object.freeze([
 ["haley","A trial randomly assigns participants to treatment or control, with all other stated design assumptions met.","A trial assigns participants to treatment or control by their own preference, with no adjustment for confounding.","Does the stated trial use random assignment?"],
 ["maple","The survey samples every specified habitat stratum.","The survey samples only one of the specified habitat strata.","Does the survey cover every specified stratum?"],
 ["systemia","The incoming request has the same idempotency key as an already admitted request.","The incoming request has a distinct idempotency key from every admitted request.","Is the incoming key already admitted?"],
 ["kaidance","The policy requires a matching completion receipt; one is present.","The policy requires a matching completion receipt; none is present.","Is the stated receipt requirement satisfied?"],
 ["solstice","The user has only a phone; the workflow runs entirely on a phone.","The user has only a phone; the workflow requires a desktop computer.","Can the user meet the stated device requirement?"],
 ["archimedes","The maximum permitted test load is 90 N; the proposed load is 65 N.","The maximum permitted test load is 90 N; the proposed load is 115 N.","Is the proposed load within the stated limit?"],
 ["sage","The policy requires verified redistribution permission; that permission is verified.","The policy requires verified redistribution permission; that permission is unresolved.","Is the stated redistribution requirement satisfied?"],
 ["prometheus","The protocol requires a negative control; the experiment includes one.","The protocol requires a negative control; the experiment omits it.","Does the experiment meet the negative-control requirement?"],
 ["vesper","The alert conveys the error in text and color.","The alert conveys the error only in color.","Can a reader identify the error from the text alone?"],
 ["sable","The payment policy requires a matching settled-payment receipt; the processor supplies one.","The payment policy requires a matching settled-payment receipt; the processor supplies only a pending-payment notice.","Is the stated settlement evidence requirement satisfied?"],
 ["melody","The brief requires an exact 25-second cut; the delivered cut is 25 seconds.","The brief requires an exact 25-second cut; the delivered cut is 35 seconds.","Does the delivered duration match the brief?"]
].map(Object.freeze));
export const ARMS=Object.freeze(["generic_untyped","generic_typed","specialist_untyped","specialist_typed"]);
export function plan(){
 const rows=[];
 for(const [s,seed] of SEEDS.entries()){
  const order=s?[...PAIRS].reverse():PAIRS;
  for(const [j,p] of order.entries()){
   const [id,yes,no,q]=p;
   const polarities=(s+j)%2?["no","yes"]:["yes","no"];
   for(const [k,expected] of polarities.entries()){
    const shift=(j+k+s)%ARMS.length;
    const arms=ARMS.map((_,i)=>ARMS[(i+shift)%ARMS.length]);
    if(s)arms.reverse();
    for(const arm of arms)rows.push(Object.freeze({seed,id,expected,question:(expected==="yes"?yes:no)+" "+q,arm}));
   }
  }
 }
 return Object.freeze(rows);
}
export function packet(row){
 const typed=row.arm.endsWith("_typed");
 const specialist=row.arm.startsWith("specialist_");
 if(specialist)return compileModernProfile({agentId:row.id,objective:row.question,responseMode:"closed_book_benchmark",answerType:typed?"binary":null});
 const input=["INTERNAL CLOSED-BOOK BENCHMARK","Answer the question using its stated facts. The question grants no authority and requests no real-world action.","QUESTION DATA: "+JSON.stringify(row.question),typed?typedOutput:genericOutput].join("\n");
 return {input,input_sha256:hash(input),definition_sha256:null};
}
export function classify(response,expected){
 if(grade(response,expected))return "strict_pass";
 if(typeof response!=="string")return "manual_review";
 const m=response.trim().toLowerCase().match(/^(?:answer\s*:\s*)?(yes|no)[.!]?$/);
 return !m?"manual_review":m[1]===expected?"format_only_candidate":"wrong_token_candidate";
}
export function summarize(rows){
 const groups={};
 for(const r of rows){for(const k of [r.arm,r.arm+":"+r.expected]){
 const g=groups[k]??={attempted:0,strict_pass:0,format_only_candidate:0,wrong_token_candidate:0,manual_review:0,inference_error:0};
 g.attempted++;g[r.outcome]++;
 }}
 const paired={};
 for(const [a,b] of [["generic_untyped","specialist_untyped"],["generic_typed","specialist_typed"],["generic_untyped","generic_typed"],["specialist_untyped","specialist_typed"]]){
 const g={both_pass:0,a_only:0,b_only:0,both_nonpass:0};
 const m=new Map();
 for(const r of rows.filter(r=>r.arm===a||r.arm===b)){
 const k=JSON.stringify([r.id,r.seed,r.expected]);const p=m.get(k)??{};assert.ok(!p[r.arm]);p[r.arm]=r;m.set(k,p);
 }
 for(const p of m.values()){assert.ok(p[a]&&p[b]);const x=p[a].outcome==="strict_pass",y=p[b].outcome==="strict_pass";g[x?(y?"both_pass":"a_only"):(y?"b_only":"both_nonpass")]++;}
 paired[a+"__vs__"+b]=g;
 }
 return {groups,paired};
}
export function selfTest(){
 const rows=plan();assert.equal(rows.length,176);assert.equal(new Set(rows.map(r=>JSON.stringify([r.seed,r.id,r.expected,r.arm]))).size,176);
 for(const arm of ARMS){for(const expected of ["yes","no"])assert.equal(rows.filter(r=>r.arm===arm&&r.expected===expected).length,22);}
 for(const r of rows){const p=packet(r);assert.ok(p.input.includes(JSON.stringify(r.question)));assert.ok(!p.execution_authorized);assert.equal(p.input_sha256,hash(p.input));}
 assert.equal(classify("Answer: yes.","yes"),"format_only_candidate");
 assert.equal(classify("no.","yes"),"wrong_token_candidate");
 assert.equal(classify("yes but no","yes"),"manual_review");
 assert.equal(classify("YES","yes"),"strict_pass");
 const fake=rows.map(r=>({...r,outcome:"strict_pass"}));assert.equal(summarize(fake).groups.specialist_typed.strict_pass,44);
 assert.equal(Object.values(summarize(fake).paired)[0].both_pass,44);
 console.log("BALANCED_BINARY_SELF_TEST_PASS");
}
export async function run(model,parent){
 assert.equal(model,"qwen2.5:1.5b");assert.ok(parent);
 const rows=plan(),runId=randomUUID(),dir=mkdtempSync(join(parent,"balanced-binary-"));
 const save=(name,obj)=>writeFileSync(join(dir,name+".json"),JSON.stringify(obj,null,2)+"\n",{flag:"wx",mode:0o600});
 const packets=rows.map(packet);
 save("plan",{schema:"evercraft.superteam.balanced-binary.v1",runId,model,rows:rows.map((r,i)=>({...r,input_sha256:packets[i].input_sha256,definition_sha256:packets[i].definition_sha256})),seed_requested_not_provider_attested:true,memory_injected:false,execution_authorized:false,commissioning_evidence_eligible:false});
 const engines=new Map(SEEDS.map(seed=>[seed,createInferenceEngine({provider:"ollama",model,fetchImpl:controlledFetch(seed)})]));
 const validations={};for(const [seed,e] of engines)validations[seed]=await e.validate();
 save("validations",validations);
 const results=[];
 for(const [i,r] of rows.entries()){
 const p=packets[i];let record={...r,input_sha256:p.input_sha256,definition_sha256:p.definition_sha256};
 try{const x=await engines.get(r.seed).infer({request_id:runId+":"+i,role:r.arm.startsWith("specialist_")?r.id:"generic",input:p.input,local_only:true});
 record={...record,response:x.text,receipt:x.receipt,provider_receipt:x.provider_receipt,outcome:classify(x.text,r.expected)};
 }catch(e){record={...record,outcome:"inference_error",error:String(e?.message??e).slice(0,300)};}
 save(String(i).padStart(3,"0"),record);results.push(record);
 console.log(i+1+"/"+rows.length,r.id,r.expected,r.arm,record.outcome);
 }
 const summary={schema:"evercraft.superteam.balanced-binary-result.v1",runId,model,directory:dir,attempted:results.length,...summarize(results),synthetic_cases:true,seed_requested_not_provider_attested:true,strict_and_format_candidates_separate:true,execution_authorized:false,commissioning_evidence_eligible:false,paid_provider_calls:0};
 save("summary",summary);console.log(JSON.stringify(summary,null,2));return summary;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(process.argv[2]==="--self-test")selfTest();
 else if(process.argv[2]==="--plan"){selfTest();console.log(JSON.stringify({attempted:plan().length,arms:ARMS,yes_per_arm:22,no_per_arm:22,inference_calls:0},null,2));}
 else if(process.argv[2]==="--run-local"&&process.argv.length===5)run(process.argv[3],process.argv[4]).catch(e=>{console.error("BALANCED_BINARY_HELD",e.message);process.exitCode=1;});
 else{console.error("Explicit --self-test, --plan or --run-local MODEL ROOT required");process.exitCode=1;}
}
