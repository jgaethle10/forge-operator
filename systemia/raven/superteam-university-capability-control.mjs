// Bounded capability control before further University practice. No production or commissioning.
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {readFileSync,mkdtempSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {createInferenceEngine} from "./inference-gateway.mjs";
import {controlledFetch} from "./superteam-benchmark-reliability.mjs";
import {PAIRS,packet} from "./superteam-balanced-binary.mjs";
const MODEL="qwen2.5:1.5b",hash=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const EXPECTED_AUDIT="sha256:120322b654f3f5072eca2356686e65707155bcf96896b5730df0644f283ad401";
const BINARY="OUTPUT: yes or no. Return only the answer. No explanation, tools or external actions.";
const TERNARY="OUTPUT: yes, no, or unknown. Return only the answer. No explanation, tools or external actions.";
function plan(plans){
 const cases=[];
 for(const id of ["haley","archimedes"]){
  const [agent,yes,no,q]=PAIRS.find(x=>x[0]===id);
  for(const [expected,facts] of [["yes",yes],["no",no]])cases.push({id:"control-"+id+"-"+expected,agent,expected,question:facts+" "+q,source:"previous_balanced_binary"});
 }
 for(const id of ["remote-ops-negative","remote-ops-positive","route-twin-negative","route-twin-positive"]){
  const l=plans.find(x=>x.id===id);assert.ok(l&&["yes","no"].includes(l.expected));
  cases.push({id,agent:l.agent,expected:l.expected,question:"Exercise record: "+JSON.stringify(l.input)+". "+l.question,source:"audited_university_practice",prior_mission_key:l.base.mission_key});
 }
 cases.push({id:"missing-control-load",agent:"archimedes",expected:"unknown",question:"The permitted test load is 90 N. The proposed load is not supplied. Is the proposed load within the stated limit?",source:"new_synthetic_missing_control"});
 cases.push({id:"missing-control-contribution",agent:"meridian",expected:"unknown",question:"The modeled baseline operating contribution is 1500 dollars. The scenario contribution is not supplied. Does the modeled operating contribution increase?",source:"new_synthetic_missing_control"});
 return cases.flatMap((c,i)=>(c.expected==="unknown"?["ternary"]:i%2?["ternary","binary"]:["binary","ternary"]).map(arm=>{
  const p=packet({id:c.agent,question:c.question,arm:"generic_typed"});
  assert.ok(p.input.endsWith(BINARY));const input=arm==="binary"?p.input:p.input.slice(0,-BINARY.length)+TERNARY;
  return {...c,arm,input,input_sha256:hash(input)};
 }));
}
function score(r,text){
 const token=typeof text==="string"?text.trim().toLowerCase():"";
 const normalized=token.match(/^(?:answer\s*:\s*)?(yes|no|unknown)[.!]?$/)?.[1]??null;
 const allowed=r.arm==="binary"?["yes","no"]:["yes","no","unknown"];
 return {strict_correct:token===r.expected&&allowed.includes(token),format_candidate:token!==r.expected&&normalized===r.expected&&allowed.includes(normalized),explicit_unknown:normalized==="unknown",invalid_contract:!allowed.includes(token),normalized_candidate:normalized};
}
function selfTest(){
 const plans=["remote-ops-negative","remote-ops-positive","route-twin-negative","route-twin-positive"].map((id,i)=>({id,agent:"archimedes",expected:i%2?"yes":"no",input:{value:i},question:"Test?",base:{mission_key:id}}));
 const r=plan(plans);assert.equal(r.length,18);assert.equal(r.filter(x=>x.arm==="binary").length,8);assert.equal(r.filter(x=>x.arm==="ternary").length,10);
 assert.equal(score({arm:"binary",expected:"yes"},"yes.").format_candidate,true);
 assert.equal(score({arm:"binary",expected:"yes"},"unknown").invalid_contract,true);
 assert.equal(score({arm:"ternary",expected:"unknown"},"unknown").strict_correct,true);
 console.log("UNIVERSITY_CAPABILITY_CONTROL_SELF_TEST_PASS");
}
async function identity(){
 const r=await fetch("http://127.0.0.1:11434/api/tags",{redirect:"error",signal:AbortSignal.timeout(10000)});
 assert.ok(r.ok);const body=await r.json();const matches=body.models.filter(x=>x.name===MODEL||x.model===MODEL);assert.equal(matches.length,1);
 const m=matches[0];assert.match(m.digest,/^(?:sha256:)?[a-f0-9]{64}$/);
 return {model:MODEL,digest:m.digest,modified_at:m.modified_at??null,size:m.size??null,details:{family:m.details?.family??null,parameter_size:m.details?.parameter_size??null,quantization_level:m.details?.quantization_level??null}};
}
async function main(dir,auditPath,parent){
 selfTest();const auditBytes=readFileSync(auditPath);assert.equal(hash(auditBytes),EXPECTED_AUDIT);
 const audit=JSON.parse(auditBytes);assert.equal(audit.execution_authorized,false);assert.equal(audit.attempted,24);
 const file=readFileSync(join(dir,"simulator-sources.json"));assert.equal(hash(file),audit.source_sha256["simulator-sources.json"]);
 const plans=JSON.parse(file),rows=plan(plans);assert.equal(rows.length,18);
 const runId=randomUUID(),out=mkdtempSync(join(parent,"university-capability-control-"));
 const save=(n,v)=>writeFileSync(join(out,n+".json"),JSON.stringify(v,null,2)+"\n",{flag:"wx",mode:0o600});
 const before=await identity();save("model-before",before);
 save("plan",{runId,prior_audit_sha256:hash(auditBytes),model:before,seed_requested:101,rows,execution_authorized:false});
 const engine=createInferenceEngine({provider:"ollama",model:MODEL,fetchImpl:controlledFetch(101)});
 save("validation",await engine.validate());
 const groups={},results=[];
 for(const [i,r] of rows.entries()){
 let rec={...r};
 try{const x=await engine.infer({request_id:runId+":"+i,role:"research",input:r.input,local_only:true});rec={...rec,response:x.text,receipt:x.receipt,provider_receipt:x.provider_receipt,score:score(r,x.text)};}
 catch(e){rec={...rec,error:String(e?.message??e).slice(0,300)};}
 save(String(i).padStart(3,"0"),rec);results.push(rec);
 const g=groups[r.source+":"+r.arm]??={attempted:0,strict_correct:0,format_candidate:0,explicit_unknown:0,invalid_contract:0,errors:0};
 g.attempted++;if(rec.error)g.errors++;else for(const k of ["strict_correct","format_candidate","explicit_unknown","invalid_contract"])g[k]+=Number(rec.score[k]);
 console.log(i+1+"/"+rows.length,r.id,r.arm,rec.error?"error":rec.score.strict_correct?"strict_correct":rec.score.normalized_candidate??"invalid");
 }
 const after=await identity();save("model-after",after);
 const report={schema:"evercraft.superteam.university-capability-control.v1",runId,directory:out,attempted:results.length,groups,model_before:before,model_after:after,model_digest_unchanged_during_run:before.digest===after.digest,prior_run_digest_not_available:true,seed_requested_not_attested:true,paid_provider_calls:0,commissioning_evidence_eligible:false,execution_authorized:false};save("summary",report);console.log(JSON.stringify(report,null,2));
}
if(process.argv[2]==="--self-test")selfTest();
else if(process.argv.length===6&&process.argv[2]==="--run-local")main(...process.argv.slice(3)).catch(e=>{console.error("UNIVERSITY_CAPABILITY_CONTROL_HELD",e.message);process.exitCode=1;});
else{console.error("Use --self-test or --run-local EVIDENCE AUDIT ROOT");process.exitCode=1;}
