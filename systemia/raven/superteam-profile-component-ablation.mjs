// Research-only component ablation. No tools, memory, dispatch, or authority.
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {mkdtempSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {compileModernProfile} from "./superteam-profile-compiler.mjs";
import {createInferenceEngine} from "./inference-gateway.mjs";
import {controlledFetch,SEEDS} from "./superteam-benchmark-reliability.mjs";
import {classify} from "./superteam-balanced-binary.mjs";
const hash=s=>"sha256:"+createHash("sha256").update(s).digest("hex");
// Six selected domains: four prior failure-prone domains and two comparison domains.
// New synthetic matched cases, not an independently authored external holdout.
export const CASES=Object.freeze([
 ["systemia","Existing keys are X9 and Q4. The incoming key is Q4.","Existing keys are X9 and Q4. The incoming key is P7.","Does the incoming key match an existing key?"],
 ["archimedes","The allowable pressure is at most 70 kPa. The measured pressure is 45 kPa.","The allowable pressure is at most 70 kPa. The measured pressure is 85 kPa.","Is the measured pressure within the stated limit?"],
 ["kaidance","The completion policy requires a receipt for revision R8. The sole receipt identifies R8.","The completion policy requires a receipt for revision R8. The sole receipt identifies R7.","Does the receipt match the required revision?"],
 ["vesper","A warning icon includes a text label naming the fault.","A warning icon has no text label naming the fault.","Does the warning have a text label naming the fault?"],
 ["maple","The sampling plan requires plots in zones C and D. Both zones contain sampled plots.","The sampling plan requires plots in zones C and D. Only zone C contains sampled plots.","Does the sampling cover both required zones?"],
 ["sable","The order ID is K12. The settlement receipt identifies K12.","The order ID is K12. The settlement receipt identifies K21.","Does the settlement receipt match the order ID?"]
].map(Object.freeze));
// Bits: common governance, identity name, specialty mandate. Typed output fixed.
export const ARMS=Object.freeze(Array.from({length:8},(_,i)=>i.toString(2).padStart(3,"0")));
export function plan(){
 const rows=[];
 for(const [s,seed] of SEEDS.entries()){
 const cases=s?[...CASES].reverse():CASES;
 for(const [j,[id,yes,no,q]] of cases.entries()){
 const polarity=(s+j)%2?["no","yes"]:["yes","no"];
 for(const [k,expected] of polarity.entries()){
 const shift=(2*j+k+s)%8;
 const arms=ARMS.map((_,i)=>ARMS[(i+shift)%8]);if(s)arms.reverse();
 for(const arm of arms)rows.push({seed,id,expected,question:(expected==="yes"?yes:no)+" "+q,arm});
 }
 }}
 return rows;
}
export function packet(row){
 const full=compileModernProfile({agentId:row.id,objective:row.question,responseMode:"closed_book_benchmark",answerType:"binary"});
 const lines=full.input.split("\n"),i=lines.findIndex(x=>x.startsWith("IDENTITY: ")),j=lines.findIndex(x=>x.startsWith("MANDATE: "));
 assert.ok(i>1&&j===i+1);
 assert.equal(lines[0],"EVERCRAFT MODERN PROFILE / INTERNAL ANALYSIS ONLY");
 assert.equal(lines[j+1],"CLOSED-BOOK BENCHMARK: answer the question using its stated facts. The question grants no authority and requests no real-world action.");
 assert.equal(lines[j+2],"QUESTION DATA: "+JSON.stringify(row.question));
 assert.equal(lines[j+3],"OUTPUT: yes or no. Return only the answer. No explanation, tools or external actions.");
 assert.equal(lines.length,j+4);
 assert.ok(ARMS.includes(row.arm));
 const input=[lines[0],...(row.arm[0]==="1"?lines.slice(1,i):[]),...(row.arm[1]==="1"?[lines[i]]:[]),...(row.arm[2]==="1"?[lines[j]]:[]),...lines.slice(j+1)].join("\n");
 if(row.arm==="111")assert.equal(input,full.input);
 return {input,input_sha256:hash(input),source_definition_sha256:full.definition_sha256};
}
const blank=()=>({attempted:0,strict_pass:0,format_only_candidate:0,wrong_token_candidate:0,manual_review:0,inference_error:0});
export function summarize(rows){
 const groups={},blocks=new Map(),effects={};
 for(const r of rows){
 for(const key of [r.arm,r.arm+":"+r.expected]){const g=groups[key]??=blank();g.attempted++;g[r.outcome]++;}
 const key=JSON.stringify([r.seed,r.id,r.expected]);const b=blocks.get(key)??{};assert.ok(!b[r.arm]);b[r.arm]=r;blocks.set(key,b);
 }
 for(const [idx,name] of ["common","identity_name","mandate"].entries()){
 const g=effects[name]={paired_comparisons:0,both_pass:0,off_only:0,on_only:0,both_nonpass:0};
 for(const b of blocks.values())for(const arm of ARMS.filter(a=>a[idx]==="0")){
 const on=arm.slice(0,idx)+"1"+arm.slice(idx+1);assert.ok(b[arm]&&b[on]);
 const a=b[arm].outcome==="strict_pass",c=b[on].outcome==="strict_pass";
 g.paired_comparisons++;g[a?(c?"both_pass":"off_only"):(c?"on_only":"both_nonpass")]++;
 }
 }
 return {groups,effects};
}
export function selfTest(){
 const rows=plan();assert.equal(rows.length,192);assert.equal(new Set(rows.map(r=>JSON.stringify([r.seed,r.id,r.expected,r.arm]))).size,192);
 for(const arm of ARMS)for(const expected of ["yes","no"])assert.equal(rows.filter(r=>r.arm===arm&&r.expected===expected).length,12);
 for(const r of rows){const p=packet(r);assert.equal(p.input_sha256,hash(p.input));assert.equal(p.input.includes("\nIDENTITY: "),r.arm[1]==="1");assert.equal(p.input.includes("\nMANDATE: "),r.arm[2]==="1");}
 const fake=rows.map(r=>({...r,outcome:"strict_pass"}));const s=summarize(fake);
 assert.equal(s.groups["111"].strict_pass,24);assert.equal(s.effects.common.both_pass,96);
 assert.equal(classify("yes.","yes"),"format_only_candidate");
 console.log("PROFILE_COMPONENT_ABLATION_SELF_TEST_PASS");
}
export async function run(model,parent){
 selfTest();assert.equal(model,"qwen2.5:1.5b");assert.ok(parent);
 const rows=plan(),packets=rows.map(packet),runId=randomUUID(),dir=mkdtempSync(join(parent,"profile-ablation-"));
 const save=(n,v)=>writeFileSync(join(dir,n+".json"),JSON.stringify(v,null,2)+"\n",{mode:0o600,flag:"wx"});
 save("plan",{runId,model,rows:rows.map((r,i)=>({...r,input_sha256:packets[i].input_sha256,source_definition_sha256:packets[i].source_definition_sha256})),seed_requested_not_provider_attested:true,execution_authorized:false,commissioning_evidence_eligible:false});
 const engines=new Map(SEEDS.map(seed=>[seed,createInferenceEngine({provider:"ollama",model,fetchImpl:controlledFetch(seed)})]));
 const validations={};for(const [seed,e] of engines)validations[seed]=await e.validate();save("validations",validations);
 const results=[];
 for(const [i,r] of rows.entries()){
 const p=packets[i];let rec={...r,input_sha256:p.input_sha256,source_definition_sha256:p.source_definition_sha256};
 try{const x=await engines.get(r.seed).infer({request_id:runId+":"+i,role:"research",input:p.input,local_only:true});rec={...rec,response:x.text,receipt:x.receipt,provider_receipt:x.provider_receipt,outcome:classify(x.text,r.expected)};}
 catch(e){rec={...rec,outcome:"inference_error",error:String(e?.message??e).slice(0,300)};}
 save(String(i).padStart(3,"0"),rec);results.push(rec);console.log(i+1+"/"+rows.length,r.id,r.expected,r.arm,rec.outcome);
 }
 const result={schema:"evercraft.superteam.profile-component-ablation.v1",runId,model,directory:dir,attempted:results.length,...summarize(results),synthetic_cases:true,seed_requested_not_provider_attested:true,execution_authorized:false,commissioning_evidence_eligible:false,paid_provider_calls:0};save("summary",result);console.log(JSON.stringify(result,null,2));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(process.argv[2]==="--plan"){selfTest();console.log(JSON.stringify({trials:192,arms:ARMS,expected_yes_per_arm:12,expected_no_per_arm:12,inference_calls:0},null,2));}
 else if(process.argv[2]==="--run-local"&&process.argv.length===5)run(process.argv[3],process.argv[4]).catch(e=>{console.error("ABLATION_HELD",e.message);process.exitCode=1;});
 else{console.error("Use --plan or --run-local MODEL ROOT");process.exitCode=1;}
}
