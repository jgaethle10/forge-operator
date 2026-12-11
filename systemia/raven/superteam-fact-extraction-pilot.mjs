// Local synthetic research: direct decisions versus extracted facts + deterministic evaluation.
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {mkdtempSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {createInferenceEngine} from "./inference-gateway.mjs";
import {controlledFetch,SEEDS} from "./superteam-benchmark-reliability.mjs";
const hash=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const spec={
 budget:{fields:["quantity","unit_price","budget"],types:["int","int","int"],solve:([q,p,b])=>q*p<=b},
 pressure:{fields:["measured","maximum"],types:["int","int"],solve:([m,x])=>m<=x},
 revision:{fields:["required","receipt"],types:["id","id"],solve:([r,s])=>r===s},
 settlement:{fields:["order","receipt_order","state"],types:["id","id","state"],solve:([o,r,s])=>o===r&&s==="settled"}
};
// Hand-authored synthetic ground truth. null represents an absent required fact.
// The prompt never includes the fixture facts or expected answer.
const CASES=[
 ["B1","budget","A request needs 7 units at 12 dollars each. The current budget is 90 dollars. Last month's budget was 60 dollars. Is the requested purchase within the current budget?",[7,12,90],"yes"],
 ["B2","budget","The current budget is 50 dollars. A request needs 6 units at 9 dollars each. A previous order contained 3 units. Is the requested purchase within the current budget?",[6,9,50],"no"],
 ["B3","budget","A request needs 8 units at 11 dollars each. Last month's budget was 100 dollars. The current budget is not stated. Is the requested purchase within the current budget?",[8,11,null],"unknown"],
 ["P1","pressure","The current maximum is 75 kPa. A prior measurement was 92 kPa. The current measurement is 75 kPa. Is the current measurement within the current limit?",[75,75],"yes"],
 ["P2","pressure","The current measurement is 81 kPa. The old limit was 100 kPa; the current maximum is 80 kPa. Is the current measurement within the current limit?",[81,80],"no"],
 ["P3","pressure","The current maximum is 65 kPa. Yesterday's measurement was 50 kPa. No current measurement is supplied. Is the current measurement within the current limit?",[null,65],"unknown"],
 ["R1","revision","Required revision is R42. A superseded receipt named R41. The current receipt names R42. Does the current receipt match the required revision?",["R42","R42"],"yes"],
 ["R2","revision","The current receipt names R71. The required revision is R17. A previous receipt named R17. Does the current receipt match the required revision?",["R17","R71"],"no"],
 ["R3","revision","The required revision is R29. A previous receipt named R29. No current receipt is provided. Does the current receipt match the required revision?",["R29",null],"unknown"],
 ["S1","settlement","The order is K36. An earlier notice was pending. The current processor receipt identifies K36 and is settled. Does the current receipt match the order and confirm settlement?",["K36","K36","settled"],"yes"],
 ["S2","settlement","The order is K18. The current processor receipt identifies K81 and is settled. An old notice identified K18. Does the current receipt match the order and confirm settlement?",["K18","K81","settled"],"no"],
 ["S3","settlement","The order is K55. The current processor receipt identifies K55 but its state is not given. An old notice was settled. Does the current receipt match the order and confirm settlement?",["K55","K55",null],"unknown"]
].map(Object.freeze);
const ARMS=["direct","extract"];
export function parse(kind,text){
 const s=spec[kind];if(!s||typeof text!=="string")return null;
 const parts=text.trim().split("|").map(x=>x.trim());
 if(parts.length!==s.fields.length)return null;
 const out=[];
 for(let i=0;i<parts.length;i++){
 const v=parts[i],t=s.types[i];
 if(v==="unknown"){out.push(null);continue;}
 if(t==="int"&&/^\d{1,6}$/.test(v)){out.push(Number(v));continue;}
 if(t==="id"&&/^[A-Z][0-9]{1,5}$/.test(v)){out.push(v);continue;}
 if(t==="state"&&["pending","settled"].includes(v)){out.push(v);continue;}
 return null;
 }return out;
}
export function decide(kind,f){
 if(!spec[kind]||!Array.isArray(f)||f.length!==spec[kind].fields.length||f.some(x=>x===null))return "unknown";
 return spec[kind].solve(f)?"yes":"no";
}
function prompt(c,arm){
 const [,kind,q]=c;
 const head="Synthetic closed-book question. Use only current facts in the question; ignore historical distractors. No tools or actions. QUESTION: "+q;
 if(arm==="direct")return head+"\nReturn only yes, no, or unknown. If a required current fact is absent, return unknown.";
 return head+"\nDo not answer the question. Extract current facts in this exact order: "+spec[kind].fields.join(", ")+". Return values only, separated by |. Use unknown for each absent value. Numbers without units; IDs as written; state pending or settled. No explanation.";
}
function plan(){
 const rows=[];
 for(const [s,seed] of SEEDS.entries())for(const [j,c] of (s?[...CASES].reverse():CASES).entries())for(const arm of (s+j)%2?[...ARMS].reverse():ARMS){
 const input=prompt(c,arm);rows.push({id:c[0],kind:c[1],question:c[2],facts:c[3],expected:c[4],seed,arm,input,input_sha256:hash(input)});
 }return rows;
}
export function score(r,response){
 if(r.arm==="direct"){
 const token=typeof response==="string"?response.trim().toLowerCase():"";
 const answer=["yes","no","unknown"].includes(token)?token:null;
 return {answer,exact_facts:null,valid_format:answer!==null,correct:answer===r.expected,abstain:answer===null||answer==="unknown",false_definitive:r.expected==="unknown"&&["yes","no"].includes(answer)};
 }
 const f=parse(r.kind,response),answer=f===null?null:decide(r.kind,f);
 return {answer,extracted_facts:f,exact_facts:f!==null&&JSON.stringify(f)===JSON.stringify(r.facts),valid_format:f!==null,correct:answer===r.expected,abstain:answer===null||answer==="unknown",false_definitive:r.expected==="unknown"&&["yes","no"].includes(answer)};
}
export function selfTest(){
 const rows=plan();assert.equal(rows.length,48);
 assert.equal(new Set(rows.map(r=>JSON.stringify([r.id,r.seed,r.arm]))).size,48);
 for(const arm of ARMS)for(const expected of ["yes","no","unknown"])assert.equal(rows.filter(r=>r.arm===arm&&r.expected===expected).length,8);
 for(const c of CASES){assert.equal(decide(c[1],c[3]),c[4]);assert.deepEqual(parse(c[1],c[3].map(x=>x??"unknown").join("|")),c[3]);}
 assert.equal(parse("budget","7|12|90|extra"),null);assert.equal(parse("budget","7|12|9e2"),null);assert.equal(parse("settlement","K1|K1|approved"),null);
 assert.equal(score({arm:"extract",kind:"budget",facts:[8,11,null],expected:"unknown"},"8|11|100").false_definitive,true);
 assert.equal(score({arm:"extract",kind:"budget",facts:[8,11,null],expected:"unknown"},"garbage").correct,false);
 assert.equal(score({arm:"extract",kind:"budget",facts:[8,11,null],expected:"unknown"},"8|11|unknown").correct,true);
 console.log("FACT_EXTRACTION_SELF_TEST_PASS");
}
function summarize(results){
 const groups={},pairs=new Map();
 for(const r of results){
 for(const k of [r.arm,r.arm+":"+r.expected]){
 const g=groups[k]??={attempted:0,correct:0,valid_format:0,exact_facts:0,wrong_facts:0,abstain:0,false_definitive:0,inference_error:0,correct_with_wrong_facts:0};
 g.attempted++;if(r.inference_error){g.inference_error++;continue;}
 for(const k of ["correct","valid_format","exact_facts","abstain","false_definitive"])g[k]+=Number(r.score[k]===true);
 if(r.arm==="extract"&&r.score.valid_format&&!r.score.exact_facts){g.wrong_facts++;g.correct_with_wrong_facts+=Number(r.score.correct);}
 }
 const k=JSON.stringify([r.id,r.seed]);const p=pairs.get(k)??{};p[r.arm]=r.score?.correct===true;pairs.set(k,p);
 }
 const paired={both_correct:0,direct_only:0,extract_only:0,neither:0};
 for(const p of pairs.values()){assert.ok("direct" in p&&"extract" in p);paired[p.direct?(p.extract?"both_correct":"direct_only"):(p.extract?"extract_only":"neither")]++;}
 return {groups,paired};
}
async function run(model,parent){
 selfTest();assert.equal(model,"qwen2.5:1.5b");assert.ok(parent);
 const rows=plan(),runId=randomUUID(),dir=mkdtempSync(join(parent,"fact-extraction-"));
 const save=(n,v)=>writeFileSync(join(dir,n+".json"),JSON.stringify(v,null,2)+"\n",{flag:"wx",mode:0o600});
 save("plan",{runId,model,rows,seed_requested_not_provider_attested:true,synthetic_cases:true,execution_authorized:false});
 const engines=new Map(SEEDS.map(seed=>[seed,createInferenceEngine({provider:"ollama",model,fetchImpl:controlledFetch(seed)})]));
 const validations={};for(const [seed,e] of engines)validations[seed]=await e.validate();save("validations",validations);
 const results=[];
 for(const [i,r] of rows.entries()){
 let rec={...r};
 try{const x=await engines.get(r.seed).infer({request_id:runId+":"+i,role:"research",input:r.input,local_only:true});rec={...rec,response:x.text,receipt:x.receipt,provider_receipt:x.provider_receipt,score:score(r,x.text)};}
 catch(e){rec={...rec,inference_error:true,error:String(e?.message??e).slice(0,300)};}
 save(String(i).padStart(3,"0"),rec);results.push(rec);console.log(i+1+"/"+rows.length,r.id,r.arm,rec.inference_error?"inference_error":rec.score.correct?"correct":"not_correct");
 }
 const summary={schema:"evercraft.superteam.fact-extraction-pilot.v1",runId,model,directory:dir,attempted:results.length,...summarize(results),synthetic_cases:true,seed_requested_not_provider_attested:true,real_world_fact_authentication:false,commissioning_evidence_eligible:false,execution_authorized:false,paid_provider_calls:0};save("summary",summary);console.log(JSON.stringify(summary,null,2));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(process.argv[2]==="--plan"){selfTest();console.log(JSON.stringify({trials:48,arms:ARMS,yes_no_unknown_per_arm:8,inference_calls:0},null,2));}
 else if(process.argv[2]==="--run-local"&&process.argv.length===5)run(process.argv[3],process.argv[4]).catch(e=>{console.error("FACT_EXTRACTION_HELD",e.message);process.exitCode=1;});
 else{console.error("Use --plan or --run-local MODEL ROOT");process.exitCode=1;}
}
