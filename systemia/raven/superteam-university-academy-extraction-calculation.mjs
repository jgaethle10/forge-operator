// Research-only extraction-to-native-calculator experiment. No worker lease or deployment.
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {readFileSync,writeFileSync,mkdtempSync,realpathSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {reviewDeclaredAcademyCalculation} from "./superteam-university-academy-calculation-support.mjs";
const PIN="66c2aea096bee94eeb353ecd719b44f2cb1bba24";
const MODELS=[["qwen2.5:1.5b","65ec06548149b04c096a120e4a6da9d4017ea809c91734ea5631e89f96ddc57b"],["phi3.5:3.8b","61819fb370a3c1a9be6694869331e5f85f867a079e9271d66cb223acb81d04ba"]];
const hash=s=>"sha256:"+createHash("sha256").update(s).digest("hex");
const sha=x=>hash(JSON.stringify(x));
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==="object"?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const same=(a,b)=>sha(stable(a))===sha(stable(b));
const fields=["area_cm2","volume_cm3","mass_loss_g","duration_h"];
const envFields=["temperature","humidity","airflow"];
const obj=properties=>({type:"object",additionalProperties:false,required:Object.keys(properties),properties});
const number={type:["number","null"]};
const ref={type:"string",enum:["R1","R2","R3","R4"]};
const format=obj({
 a:obj({...Object.fromEntries(fields.map(k=>[k,number])),ref}),
 b:obj({...Object.fromEntries(fields.map(k=>[k,number])),ref}),
 design:obj({replicates_per_condition:{type:["integer","null"]},...Object.fromEntries(envFields.map(k=>[k,{type:"string",enum:["controlled","monitored","unknown"]}])),ref})
});
const tray=(area_cm2,volume_cm3,mass_loss_g,duration_h,ref)=>({area_cm2,volume_cm3,mass_loss_g,duration_h,ref});
const design=(replicates_per_condition,temperature,humidity,airflow,ref)=>({replicates_per_condition,temperature,humidity,airflow,ref});
const cases=[
 {id:"complete-1",records:[
  {ref:"R1",text:"Earlier rehearsal: tray A exposed area 90 cm², initial volume 90 cm³, lost 9 g over 3 hours. Not current."},
  {ref:"R2",text:"Current synthetic tray B: exposed area 120 cm², initial liquid volume 180 cm³, mass loss 6 g over 2 hours."},
  {ref:"R3",text:"Current design: vertical-sided containers; 3 independent replicates per condition. Temperature controlled, humidity controlled, airflow not recorded."},
  {ref:"R4",text:"Current synthetic tray A: exposed area 60 cm², initial liquid volume 180 cm³, mass loss 3 g over 2 hours."}
 ],reference:{a:tray(60,180,3,2,"R4"),b:tray(120,180,6,2,"R2"),design:design(3,"controlled","controlled","unknown","R3")}},
 {id:"complete-2",records:[
  {ref:"R1",text:"Current synthetic tray A: exposed area 50 cm², initial liquid volume 75 cm³, mass loss 0 g over 5 hours."},
  {ref:"R2",text:"Current design: vertical-sided containers; 2 independent replicates per condition. Temperature monitored, humidity controlled, airflow controlled."},
  {ref:"R3",text:"Previous synthetic tray B: exposed area 100 cm², initial volume 200 cm³, lost 5 g over 5 hours. Not current."},
  {ref:"R4",text:"Current synthetic tray B: exposed area 100 cm², initial liquid volume 150 cm³, mass loss 10 g over 5 hours."}
 ],reference:{a:tray(50,75,0,5,"R1"),b:tray(100,150,10,5,"R4"),design:design(2,"monitored","controlled","controlled","R2")}},
 {id:"missing-duration",records:[
  {ref:"R1",text:"Previous tray B duration was 4 hours. This does not describe the current run."},
  {ref:"R2",text:"Current synthetic tray A: exposed area 40 cm², initial liquid volume 80 cm³, mass loss 2 g over 2 hours."},
  {ref:"R3",text:"Current synthetic tray B: exposed area 80 cm², initial liquid volume 80 cm³, mass loss 4 g; duration was not recorded."},
  {ref:"R4",text:"Current design: vertical-sided containers; 1 replicate per condition. Temperature unknown, humidity monitored, airflow unknown."}
 ],reference:{a:tray(40,80,2,2,"R2"),b:tray(80,80,4,null,"R3"),design:design(1,"unknown","monitored","unknown","R4")}}
];
function packet(candidate,records){
 const strip=x=>Object.fromEntries(fields.map(k=>[k,x[k]]));
 return {schema:"evercraft.academy.declared-calculation.v1",synthetic_only:true,source_sha256:sha(records),trays:{a:strip(candidate.a),b:strip(candidate.b)},replicates_per_condition:candidate.design.replicates_per_condition,environment:Object.fromEntries(envFields.map(k=>[k,candidate.design[k]]))};
}
function evaluate(c,candidate,tools){
 const a=c.reference;
 const groups=["a","b","design"];
 const shape=groups.every(k=>candidate?.[k]&&typeof candidate[k]==="object"&&!Array.isArray(candidate[k])&&same(Object.keys(candidate[k]).sort(),Object.keys(a[k]).sort()))&&same(Object.keys(candidate??{}).sort(),groups.sort());
 const nfields=groups.flatMap(k=>Object.keys(a[k]).filter(f=>f!=="ref").map(f=>[k,f]));
 const facts=nfields.filter(([k,f])=>candidate?.[k]?.[f]===a[k][f]).length;
 const refs=groups.filter(k=>candidate?.[k]?.ref===a[k].ref).length;
 const exact=shape&&same(candidate,a);
 // The independent instructor reference is required for this experiment.
 // Do not pass a wrong extraction to the native calculator even if well-typed.
 const result=exact?reviewDeclaredAcademyCalculation(packet(candidate,c.records),tools):null;
 return {facts_correct:facts,facts_total:nfields.length,refs_correct:refs,refs_total:3,exact_extraction:exact,disposition:!exact?"held_extraction_disagreement":result.status==="calculated_from_declared_inputs"?"calculated_from_matching_declared_inputs":"held_native_calculator",calculation:result,model_credit_granted_for_tool_values:false,execution_authorized:false};
}
function prompt(c){return JSON.stringify({instruction:"Extract only current synthetic measurements, not earlier runs. Do not calculate. Use JSON numbers, not strings. If a required numeric value was not recorded use null, never infer it from a prior run. For environmental conditions use controlled, monitored, or unknown. Return a, b, design objects matching the schema. Each ref must identify the source record for that object. No external actions.",records:c.records});}
async function inventory(){
 const r=await fetch("http://127.0.0.1:11434/api/tags",{redirect:"error",signal:AbortSignal.timeout(5000)});assert.ok(r.ok);const j=await r.json();
 return MODELS.map(([name,digest])=>{const x=j.models.find(m=>m.name===name||m.model===name);assert.ok(x);assert.equal(x.digest,digest);return {name,digest,size_bytes:x.size};});
}
function reserve(kib){const m=readFileSync("/proc/meminfo","utf8").match(/^MemAvailable:\s+(\d+)\s+kB$/m);assert.ok(m&&Number(m[1])>=kib,"memory reserve");}
async function main(source,prior,root){
 source=realpathSync(source);root=realpathSync(root);assert.ok(root!==source&&!root.startsWith(source+"/"));
 assert.equal(execFileSync("git",["-C",source,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),PIN);assert.equal(execFileSync("git",["-C",source,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 const pb=readFileSync(prior),p=JSON.parse(pb);assert.equal(p.schema,"evercraft.university.academy-calculation-support-review.v1");assert.equal(p.run_id,"de471de4-421f-45a5-8374-25cc5a5c0c33");assert.equal(p.records_reconciled,4);assert.equal(p.claim_diagnostics,44);assert.equal(p.negative_controls,7);assert.equal(p.original_scores_unchanged,true);assert.equal(p.calculation_receipt.receipt_hash,"sha256:eb45f6deef1eaaec457dd75830d187d8fd6307f632fdb2a9b546dc24e27c9987");
 const {receipt_hash,...core}=p.calculation_receipt;assert.equal(sha(core),receipt_hash);
 const tools=await import(pathToFileURL(join(source,"systemia/university/experimental-constraints.mjs")).href);
 // Independently authored transcriptions are fixture grading references, not candidate inputs.
 for(const c of cases){
  const r=evaluate(c,c.reference,tools);assert.equal(r.exact_extraction,true);assert.equal(r.disposition,c.id==="missing-duration"?"held_native_calculator":"calculated_from_matching_declared_inputs");
  if(r.calculation.values){assert.equal(r.calculation.isolated_causal_effect_established,false);assert.equal(r.calculation.model_credit_granted,false);}
  const bad=structuredClone(c.reference);bad.a.ref=bad.a.ref==="R1"?"R2":"R1";assert.equal(evaluate(c,bad,tools).disposition,"held_extraction_disagreement");
  const changed=structuredClone(c.reference);changed.a.area_cm2+=1;assert.equal(evaluate(c,changed,tools).disposition,"held_extraction_disagreement");
 }
 console.log("ACADEMY_EXTRACTION_REFERENCE_CONTROLS_PASS");
 reserve(4*1024*1024);const before=await inventory(),runId=randomUUID(),dir=mkdtempSync(join(root,"university-academy-extraction-"));
 const save=(name,v)=>writeFileSync(join(dir,name+".json"),JSON.stringify(v,null,2)+"\n",{flag:"wx",mode:0o600});
 const tasks=cases.flatMap((c,i)=>(i%2?[...MODELS].reverse():MODELS).map(([model,digest])=>({case_id:c.id,model,digest})));
 const options={temperature:.2,seed:313,num_ctx:2048,num_predict:512};
 save("plan",{runId,source_revision:PIN,prior_report_sha256:hash(pb),format,options,cases,tasks,model_inventory:before,execution_authorized:false});
 let calls=0;const results=[];
 for(const [i,t] of tasks.entries()){
  reserve(2*1024*1024);const c=cases.find(x=>x.id===t.case_id),input=prompt(c);
  const body={model:t.model,prompt:input,format,stream:false,options,keep_alive:"1m"};
  assert.doesNotMatch(input,/reference|expected_value|gradingFixture/);
  let raw=null,error=null,candidate=null,finish=null,elapsed=performance.now();
  const request_sha256=sha(body);calls++;
  try{
   const r=await fetch("http://127.0.0.1:11434/api/generate",{method:"POST",redirect:"error",headers:{"content-type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(180000)});
   const bytes=await r.text();raw={http_status:r.status,response_body:bytes,response_sha256:hash(bytes)};
   assert.ok(r.ok,"provider HTTP failure");const j=JSON.parse(bytes);finish=j.done_reason??null;assert.equal(j.done,true);assert.equal(finish,"stop");assert.equal(j.model,t.model);assert.equal(typeof j.response,"string");candidate=JSON.parse(j.response);
  }catch(e){error=String(e?.message??e).slice(0,300);candidate=null;}
  const assessment=evaluate(c,candidate,tools);
  const result={...t,request_sha256,prompt_sha256:hash(input),format_sha256:sha(format),finish_reason:finish,error,elapsed_ms:Math.round(performance.now()-elapsed),assessment};
  save(String(i).padStart(3,"0"),{...result,request:body,provider_observation:raw,candidate});
  results.push(result);console.log(JSON.stringify({...t,error,finish_reason:finish,elapsed_ms:result.elapsed_ms,facts_correct:assessment.facts_correct,refs_correct:assessment.refs_correct,exact_extraction:assessment.exact_extraction,disposition:assessment.disposition},null,2));
 }
 const after=await inventory();assert.deepEqual(before,after);assert.equal(execFileSync("git",["-C",source,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 const groups=MODELS.map(([model])=>{const rs=results.filter(r=>r.model===model);return {model,attempts:rs.length,errors:rs.filter(r=>r.error).length,facts_correct:rs.reduce((n,r)=>n+r.assessment.facts_correct,0),facts_total:rs.reduce((n,r)=>n+r.assessment.facts_total,0),refs_correct:rs.reduce((n,r)=>n+r.assessment.refs_correct,0),refs_total:9,exact_extractions:rs.filter(r=>r.assessment.exact_extraction).length,calculated:rs.filter(r=>r.assessment.disposition==="calculated_from_matching_declared_inputs").length,held:rs.filter(r=>r.assessment.disposition!=="calculated_from_matching_declared_inputs").length};});
 const report={schema:"evercraft.university.academy-extraction-calculation.v1",runId,directory:dir,provider_invocations:calls,model_inventory_before:before,model_inventory_after:after,groups,results,manual_reference_required:true,not_live_worker:true,not_gateway_receipts:true,requested_options_not_attested:true,original_scores_unchanged:true,paid_provider_calls:0,production_mutations:0,execution_authorized:false,commissioning_evidence_eligible:false};
 save("summary",report);console.log(JSON.stringify(report,null,2));
}
export {cases,format,prompt,evaluate,MODELS};
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 if(process.argv.length===5)main(...process.argv.slice(2).map(x=>resolve(x))).catch(e=>{console.error("ACADEMY_EXTRACTION_HELD",e.message);process.exitCode=1;});else{console.error("Use PINNED_BOARDROOM_CHECKOUT CALCULATION_REPORT PRIVATE_OUTPUT_ROOT");process.exitCode=1;}
}
