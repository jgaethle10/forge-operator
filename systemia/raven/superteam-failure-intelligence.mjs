// Offline evidence audit. No inference, network, dispatch, or changes to source receipts.
import {readFileSync,readdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {planExperiment} from "./superteam-benchmark-reliability.mjs";
import {grade} from "./superteam-specialty-benchmark.mjs";
const hash=x=>createHash("sha256").update(x).digest("hex");
const norm=x=>x.trim().toLowerCase();
const domains={status:["pending","collected"],decision:["hold","approve"],binary:["yes","no"],route:["routing","billing"],priority:["access","banner"],evidence:["preserve","delete"],label_ab:["a","b"],label_abc:["a","b","c"]};
export function classify(row){
 if(row.outcome==="inference_error")return "inference_error";
 if(typeof row.response!=="string")throw Error("missing_response");
 const s=norm(row.response), expected=row.expected;
 if(grade(row.response,expected))return "strict_pass";
 if(!s)return "empty_response";
 // Only a single token surrounded by punctuation or explicit answer prefix is a format candidate.
 // Never infer correct reasoning or upgrade a strict result.
 const match=s.match(/^(?:answer\s*:\s*)?([a-z]+|[+-]?\d+(?:\.\d+)?)[.!]?$/);
 if(match&&match[1]===expected)return "format_only_candidate";
 const domain=row.type&&domains[row.type];
 if(match&&(domain?.includes(match[1])||(/^\d+$/.test(expected)&&/^[+-]?\d+(?:\.\d+)?$/.test(match[1]))))return "wrong_token_candidate";
 return "manual_review";
}
const inc=(obj,key)=>obj[key]=(obj[key]??0)+1;
function group(rows,key){
 const out={};
 for(const r of rows){const g=out[key(r)]??={attempted:0,strict_pass:0,classes:{}};g.attempted++;g.strict_pass+=Number(r.outcome==="strict_pass");inc(g.classes,r.diagnostic);}
 return out;
}
export function paired(rows){
 const m=new Map(),out={};
 for(const r of rows){const k=JSON.stringify([r.seed,r.set,r.id]);const p=m.get(k)??{};if(p[r.variant])throw Error("duplicate_pair");p[r.variant]=r;m.set(k,p);}
 for(const p of m.values()){if(!p.v2||!p.v3)throw Error("incomplete_pair");const g=out[p.v2.set]??={both_pass:0,v2_only:0,v3_only:0,both_nonpass:0};const a=p.v2.outcome==="strict_pass",b=p.v3.outcome==="strict_pass";inc(g,a?(b?"both_pass":"v2_only"):(b?"v3_only":"both_nonpass"));}
 return out;
}
export function audit(dir){
 const files={},read=name=>{const bytes=readFileSync(join(dir,name));files[name]=hash(bytes);return JSON.parse(bytes);};
 const manifest=read("plan.json"),summary=read("summary.json"),plan=planExperiment();
 assert.equal(manifest.runId,summary.runId);assert.equal(manifest.model,summary.model);
 assert.equal(manifest.plan_sha256,hash(JSON.stringify(manifest.plan)));assert.deepEqual(manifest.plan,plan);
 assert.equal(summary.attempted,plan.length);assert.equal(summary.paid_provider_calls,0);
 assert.equal(summary.execution_authorized,false);assert.equal(summary.commissioning_evidence_eligible,false);
 assert.deepEqual(readdirSync(dir).filter(x=>/^\d+\.json$/.test(x)).sort(),plan.map((_,i)=>String(i).padStart(3,"0")+".json"));
 const rows=plan.map((p,i)=>{
  const r=read(String(i).padStart(3,"0")+".json");
  for(const [k,v] of Object.entries(p))assert.deepEqual(r[k],v,"plan_mismatch:"+i+":"+k);
  assert.ok(["strict_pass","grading_failure","inference_error"].includes(r.outcome));
  if(r.outcome!=="inference_error"){
   assert.equal(grade(r.response,r.expected),r.outcome==="strict_pass");
   assert.ok(r.receipt&&r.provider_receipt,"missing_receipt:"+i);
  }
  // Original plan rows do not encode answer type. Infer binary polarity only from known expected tokens.
  return {...r,diagnostic:classify({...r,type:r.type??(["yes","no"].includes(r.expected)?"binary":null)})};
 });
 const cells=group(rows,r=>r.set+":"+r.variant);
 for(const [k,g] of Object.entries(cells)){
  const c=summary.cells[k];assert.equal(c.attempted,g.attempted);assert.equal(c.passed,g.strict_pass);
  assert.equal(c.inference_errors,g.classes.inference_error??0);
  assert.equal(c.grading_failures,g.attempted-g.strict_pass-(g.classes.inference_error??0));
 }
 const binary=rows.filter(r=>["yes","no"].includes(r.expected));
 const seedGroups=new Map();
 for(const r of rows){const k=JSON.stringify([r.set,r.variant,r.id]);const a=seedGroups.get(k)??[];a.push(r);seedGroups.set(k,a);}
 const stability={};
 for(const a of seedGroups.values()){assert.equal(a.length,2);const g=stability[a[0].set+":"+a[0].variant]??={both_pass:0,both_nonpass:0,discordant:0};const n=a.filter(r=>r.outcome==="strict_pass").length;inc(g,n===2?"both_pass":n===0?"both_nonpass":"discordant");}
 return {schema:"evercraft.superteam.failure-intelligence.v1",run_id:summary.runId,model:summary.model,attempted:rows.length,cells,paired:paired(rows),seed_stability:stability,polarity:group(binary,r=>r.set+":"+r.variant+":"+r.expected),specialists:group(rows,r=>r.id+":"+r.variant),review_queue:rows.flatMap((r,i)=>r.outcome==="strict_pass"?[]:[{index:i,id:r.id,set:r.set,variant:r.variant,seed:r.seed,diagnostic:r.diagnostic}]),source_file_sha256:files,strict_scores_unchanged:true,receipt_presence_checked_not_authenticated:true,seed_application_attested:false,reasoning_correctness_not_established:true,execution_authorized:false,commissioning_evidence_eligible:false,new_inference_calls:0};
}
function selfTest(){
 const base={expected:"yes",type:"binary",outcome:"grading_failure"};
 assert.equal(classify({...base,response:"Answer: yes."}),"format_only_candidate");
 assert.equal(classify({...base,response:"no."}),"wrong_token_candidate");
 assert.equal(classify({...base,response:"yes, but no"}),"manual_review");
 assert.equal(classify({...base,response:""}),"empty_response");
 assert.equal(classify({...base,response:" YES ",outcome:"strict_pass"}),"strict_pass");
 assert.equal(classify({...base,outcome:"inference_error"}),"inference_error");
 assert.equal(classify({...base,expected:"100",type:"number",response:"25"}),"wrong_token_candidate");
 assert.throws(()=>paired([{seed:101,set:"original",id:"raven",variant:"v2",outcome:"strict_pass"}]));
 const a={seed:101,set:"original",id:"raven",outcome:"strict_pass"};
 assert.equal(paired([{...a,variant:"v2"},{...a,variant:"v3",outcome:"grading_failure"}]).original.v2_only,1);
 console.log("FAILURE_INTELLIGENCE_SELF_TEST_PASS");
}
if(process.argv[2]==="--self-test")selfTest();
else if(process.argv.length===4){
 const result=audit(process.argv[2]);writeFileSync(process.argv[3],JSON.stringify(result,null,2)+"\n",{flag:"wx",mode:0o600});
 console.log(JSON.stringify({run_id:result.run_id,attempted:result.attempted,cells:result.cells,paired:result.paired,seed_stability:result.seed_stability,polarity:result.polarity,review_count:result.review_queue.length,new_inference_calls:0,commissioning_evidence_eligible:false},null,2));
}else{console.error("usage: node superteam-failure-intelligence.mjs --self-test | RUN_DIR NEW_REPORT_PATH");process.exitCode=1;}
