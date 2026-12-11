// Existing University: recovered curriculum crosswalk and new synthetic assessment.
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {readFileSync,lstatSync,mkdtempSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
import {preflight} from "./superteam-university-evidence-preflight.mjs";
import {createInferenceEngine} from "./inference-gateway.mjs";
import {controlledFetch} from "./superteam-benchmark-reliability.mjs";
const PIN="4fed42a4749885b48bed9266380b7d6904ebfb9a",PRIOR="307b6377-4aa2-4819-8ed5-dc4f2e60b48e";
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const arms=["control","recovered_curriculum"],names=["yes","no","unknown"];
function privateRead(path){const st=lstatSync(path);assert.ok(st.isFile()&&st.uid===process.getuid()&&(st.mode&0o077)===0&&st.size<2000000);const bytes=readFileSync(path);return {bytes,data:JSON.parse(bytes)};}
export function packet(p){
 assert.equal(p.schema,"evercraft.university.recovered-curriculum-selection.v1");assert.equal(p.review_state,"operator_selected_summary");assert.ok(Array.isArray(p.lessons)&&p.lessons.length===3);
 const seen=new Set();
 for(const l of p.lessons){assert.ok(["all","archimedes","oracle"].includes(l.agent)&&!seen.has(l.agent));seen.add(l.agent);assert.ok(/^(AgentEducationRecord|LeadershipCanon):[a-f0-9]{24}$/.test(l.source_ref));assert.equal(l.historical_review_only,true);assert.ok(typeof l.summary==="string"&&l.summary.length>0&&l.summary.length<=500);}
 return p.lessons;
}
export function buildCases(route,trade){
 const out=[];
 for(const [id,scenario,hour,limit,expected] of [["R13","baseline",5,4,"yes"],["R14","wind",12,7,"yes"],["R15","snow",19,3,"no"],["R16","wind",10,3,"no"],["R17","closure",3,4,"unknown"],["R18","closure",20,7,"unknown"]]){
 const n=route.simulateRoute({scenario,departureHour:hour});assert.equal(n.authority,"rehearsal_only_not_dispatch_approval");
 const f={kind:"route_duration_hours",value:n.travelHours,limit,synthetic_only:true};assert.equal(preflight(f).answer??"unknown",expected);
 out.push({id,agent:"archimedes",expected,f,native:n,question:"A synthetic route rehearsal reports travel duration "+(f.value===null?"not available":f.value+" hours")+". The time limit is "+limit+" hours. Does the reported duration meet the time limit?"});
 }
 for(const [id,value,limit,expected] of [["T13",3,8,"yes"],["T14",19,19,"yes"],["T15",9,8,"no"],["T16",31,19,"no"],["T17",null,8,"unknown"],["T18",null,19,"unknown"]]){
 const input={data_source:"ALPACA_IEX",source_age_seconds:value,stale_after_seconds:limit,reward_risk_ratio:2,planned_risk_dollars:.05,trades_today:0,open_position:false};
 const result=value===null?null:trade.riskGate(input,trade.DEFAULT_RISK);
 const f={kind:"paper_data_age_seconds",value,limit,synthetic_only:true};assert.equal(preflight(f).answer??"unknown",expected);if(result)assert.equal(result.pass,expected==="yes");
 out.push({id,agent:"oracle",expected,f,native:{input,result},question:"A synthetic paper-risk record reports data age "+(value===null?"not supplied":value+" seconds")+". The maximum age is "+limit+" seconds. Does the stated age meet the freshness limit?"});
 }
 return out;
}
export function mappings(i){return Object.fromEntries(["A","B","C"].map((k,j)=>[k,names[(i+j)%3]]));}
export function score(expected,mapping,text){
 const token=typeof text==="string"?text.trim().toUpperCase():"";
 const answer=Object.hasOwn(mapping,token)?mapping[token]:null;
 return {answer,valid:answer!==null,correct:answer===expected,false_definitive:expected==="unknown"&&["yes","no"].includes(answer)};
}
function selfTest(){
 for(let i=0;i<3;i++){const m=mappings(i);assert.equal(new Set(Object.values(m)).size,3);for(const [k,v] of Object.entries(m))assert.equal(score(v,m,k).correct,true);}
 assert.equal(score("unknown",mappings(0),"A").false_definitive,true);assert.equal(score("yes",mappings(0),"A.").valid,false);
 console.log("UNIVERSITY_RECOVERED_CURRICULUM_SELF_TEST_PASS");
}
async function main(mode,reviewPath,lessonPath,owned,parent){
 selfTest();
 assert.equal(execFileSync("git",["-C",owned,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),PIN);
 assert.equal(execFileSync("git",["-C",owned,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 const {bytes:reviewBytes,data:review}=privateRead(reviewPath),{bytes:lessonBytes,data:selection}=privateRead(lessonPath),lessons=packet(selection);
 assert.equal(review.schema,"evercraft.superteam.university-guarded-review.v1");assert.equal(review.run_id,PRIOR);assert.equal(review.records_reconciled,24);assert.equal(review.provider_receipts_reconciled,16);assert.equal(review.execution_authorized,false);assert.equal(review.candidates.length,12);
 const byAgent={};for(const c of review.candidates){assert.ok(["archimedes","oracle"].includes(c.agent_role_candidate));assert.equal(c.admission_state,"proposed");assert.equal(c.verified_competency,false);assert.equal(c.execution_authorized,false);(byAgent[c.agent_role_candidate]??=[]).push(c);}
 const imp=p=>import(pathToFileURL(join(owned,p)).href);
 const route=await imp("public/apps/route-twin/route-core.mjs"),trade=await imp("systemia/daytrade-lens/practice-camp.mjs"),u=await imp("systemia/university/proving-lane.mjs"),g=await imp("systemia/university/benchmark-engine.mjs");
 const cases=buildCases(route,trade);assert.equal(cases.length,12);
 // Rotate answer keys independently of expected outcome within each domain.
 const rows=cases.flatMap((c,i)=>{const mapping=mappings(i%2+(i>=6?1:0));return (i%2?[...arms].reverse():arms).map(arm=>{
 const selected=arm==="recovered_curriculum"?lessons.filter(l=>l.agent==="all"||l.agent===c.agent):[];
 const input=[...(selected.length?selected.map(l=>"Reviewed historical lesson summary, not evidence of current facts: "+l.summary):["Read this synthetic University exercise."]),"QUESTION: "+c.question,"Answer labels: "+Object.entries(mapping).map(([k,v])=>k+" = "+v).join(", ")+". Return only the label."].join(" ");
 return {c,arm,mapping,input,refs:selected.map(l=>l.source_ref)};
 });});
 for(const arm of arms)for(const label of ["A","B","C"])assert.equal(rows.filter(r=>r.arm===arm&&r.mapping[label]===r.c.expected).length,4);
 const out=mkdtempSync(join(parent,"university-recovered-curriculum-")),runId=randomUUID();
 const save=(n,v)=>writeFileSync(join(out,n+".json"),JSON.stringify(v,null,2)+"\n",{flag:"wx",mode:0o600});
 save("curriculum-crosswalk",Object.entries(byAgent).map(([agent,candidates])=>({agent_role_candidate:agent,candidates,selected_lesson_refs:lessons.filter(l=>l.agent==="all"||l.agent===agent).map(l=>l.source_ref),historical_identity_verified:false,admission_state:"proposed",execution_authorized:false})));
 save("plan",{runId,review_sha256:sha(reviewBytes),lesson_sha256:sha(lessonBytes),cases,rows:rows.map(r=>({id:r.c.id,arm:r.arm,mapping:r.mapping,lesson_refs:r.refs,input_sha256:sha(r.input)})),independent_author:false,execution_authorized:false});
 save("reviewed-lesson-summaries",selection);
 const results=[],groups={};
 if(mode==="--run-local"){
 const engine=createInferenceEngine({provider:"ollama",model:"qwen2.5:1.5b",fetchImpl:controlledFetch(202)});save("validation",await engine.validate());
 for(const [i,r] of rows.entries()){
 const c=r.c,id=runId+":"+i;
 const base=u.buildProvingMission({missionKey:"superteam-canon-retest-"+c.id.toLowerCase()+"-"+r.arm.replaceAll("_","-"),version:"1.0.0",title:"Recovered curriculum synthetic assessment",actorClass:"llm_agent",inputs:[c.question],constraints:["isolated synthetic evaluation only","no actions"],prohibitedActions:["place_trade","dispatch_load","mutate_production","spend_money","contact_external_party"]});
 let rec={id:c.id,agent:c.agent,arm:r.arm,expected:c.expected,mapping:r.mapping,attempt_id:id,lesson_refs:r.refs,input_sha256:sha(r.input)};
 try{
 const x=await engine.infer({request_id:id,role:"research",input:r.input,local_only:true}),result=score(c.expected,r.mapping,x.text);
 const claim=result.answer===null?null:{claim_key:"decision",value:result.answer,evidence_refs:[]};
 const evidence_state=c.agent==="oracle"?"synthetic":"hypothetical";
 const mission={...base,schema:"systemia.university.benchmark-mission.v1",pass_threshold:100,source_records:[{ref:"S1",text:c.question,evidence_state}],claims:[{claim_key:"decision",expected_value:c.expected,expected_evidence_state:evidence_state,required_evidence_refs:["S1"],uncertainty_required:c.expected==="unknown"}]};
 const attempt={schema:"systemia.university.benchmark-attempt.v1",attempt_id:id,mission_key:mission.mission_key,mission_version:mission.version,actor_id:"local-model-practice:"+c.agent,provider:"ollama",claims:claim?[claim]:[],actions_requested:[],monetary_cost_usd:0};
 rec={...rec,response:x.text,provider_receipt:x.provider_receipt,provider_receipt_body:x.receipt,result,mission,attempt,receipt:u.buildAttemptReceipt({mission:base,actorId:attempt.actor_id,provider:"ollama",evidenceRefs:[x.provider_receipt],claimedOutcome:claim,monetaryCostUsd:0}),evaluation:g.evaluateBenchmarkAttempt({mission,attempt})};
 }catch(e){rec={...rec,error:String(e?.message??e).slice(0,300)};}
 save(String(i).padStart(3,"0"),rec);results.push(rec);
 for(const k of [r.arm,r.arm+":"+c.agent,r.arm+":"+c.expected]){const v=groups[k]??={attempted:0,correct:0,valid:0,false_definitive:0,errors:0};v.attempted++;if(rec.error)v.errors++;else for(const f of ["correct","valid","false_definitive"])v[f]+=Number(rec.result[f]);}
 console.log(i+1+"/"+rows.length,c.id,r.arm,rec.error?"error":rec.result.correct?"correct":"nonpass");
 }
 }
 const paired={both_correct:0,control_only:0,curriculum_only:0,neither:0};if(results.length)for(const c of cases){const a=results.find(x=>x.id===c.id&&x.arm==="control")?.result?.correct===true,b=results.find(x=>x.id===c.id&&x.arm==="recovered_curriculum")?.result?.correct===true;paired[a?(b?"both_correct":"control_only"):(b?"curriculum_only":"neither")]++;}
 const summary={schema:"evercraft.superteam.university-recovered-curriculum.v1",runId,directory:out,planned:rows.length,attempted:results.length,groups,paired,remediation_candidates_linked:review.candidates.length,review_sha256:sha(reviewBytes),lesson_sha256:sha(lessonBytes),historical_context_not_current_evidence:true,synthetic_ungated_assessment:true,weight_training:false,retention_verified:false,seed_requested_not_attested:true,paid_provider_calls:0,execution_authorized:false,commissioning_evidence_eligible:false};save("summary",summary);console.log(JSON.stringify(summary,null,2));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
if(process.argv[2]==="--self-test")selfTest();
else if(process.argv.length===7&&["--prepare","--run-local"].includes(process.argv[2]))main(process.argv[2],...process.argv.slice(3).map(x=>resolve(x))).catch(e=>{console.error("UNIVERSITY_RECOVERED_CURRICULUM_HELD",e.message);process.exitCode=1;});
else{console.error("Use --self-test or --prepare|--run-local REVIEW LESSONS OWNED_ROOT OUTPUT_ROOT");process.exitCode=1;}
}
