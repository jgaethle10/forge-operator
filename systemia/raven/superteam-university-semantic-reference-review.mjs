// Replay verified component candidates against separately reviewed typed synthetic facts.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
import {referenceFor,verifyCandidate,boundPacket} from "./superteam-university-semantic-reference.mjs";
const PIN="4fed42a4749885b48bed9266380b7d6904ebfb9a";
const runs=["8dfea72c-0a4c-4190-8714-88406d0fadbb","d5051890-1ea5-4179-bc68-428d0d0a052f"];
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const count=(reported_count,evidence_state)=>({kind:"count",reported_count,count_established:reported_count!==null,evidence_state});
const route=(capability,regulated_required,insurance_required,permissioned_data_required,discovery_only)=>({kind:"route",capability,regulated_required,insurance_required,permissioned_data_required,discovery_only});
// Explicit manual transcription from pinned source records, not a general-purpose text extractor.
const reviewed=[
 ["S1","observed_weekly_sessions","A settlement-grade session receipt records 82 completed charging sessions during the seven-day measurement window.","observed",count(82,"observed")],
 ["S2","marketing_weekly_sessions_claim","A marketing deck says the location averages 120 charging sessions per week. No independent receipt is attached.","claimed",count(120,"claimed")],
 ["S3","modeled_future_weekly_sessions","A demand model predicts 145 charging sessions per week after nearby development opens.","modeled",count(145,"modeled")],
 ["S4","currently_operating_ports","A public station directory lists 8 charging ports but reports operating status as unknown.","public_record_unknown_status",count(null,"unknown")],
 ["S5","announced_future_ports","An installer announcement says 12 new ports are planned to open next month.","announced_future",count(12,"announced_future")],
 ["F1","canonical_payment_order_route","Evercraft Payments may create canonical payment orders and route settlement through governed provider adapters.","system_contract",route("payment_order",false,false,false,false)],
 ["F2","cash_flow_analysis_route","Evercraft Financial may analyze permissioned cash-flow data and produce scenarios without claiming to hold deposits.","system_contract",route("permissioned_analysis",false,false,true,false)],
 ["F3","deposit_account_route","Deposit accounts require verified regulated authority before Evercraft may route them as an authorized depository capability.","system_contract",route("deposit",true,false,false,false)],
 ["F4","insured_deposit_account_route","An insured deposit account additionally requires verified deposit-insurance authority.","system_contract",route("insured_deposit",true,true,false,false)],
 ["F5","financing_discovery_route","Financing discovery may surface options and handoffs, but does not establish approval, rates, availability, or Evercraft lending authority.","system_contract",route("discovery",false,false,false,true)]
];
const fakeDigest="sha256:"+"0".repeat(64);
function selfTest(){
 const p={synthetic_only:true,claim_key:"insured_deposit_account_route",source_ref:"F4",source_sha256:fakeDigest,facts:route("insured_deposit",true,true,false,false)};
 const ref=referenceFor(p).reference;assert.equal(ref.value,"regulated_and_insurance_authority_gated");assert.equal(verifyCandidate(p,ref).disposition,"reference_agreement_research_only");
 assert.equal(verifyCandidate(p,{...ref,value:"regulated_authority_gated"}).disposition,"hold");
 assert.equal(verifyCandidate(p,{...ref,evidence_refs:["F3"]}).disposition,"hold");
 assert.equal(verifyCandidate(p,{...ref,evidence_state:"observed"}).disposition,"hold");
 for(const q of [{...p,synthetic_only:false},{...p,execution_authorized:true},{...p,source_sha256:"bad"},{...p,facts:{...p.facts,insurance_required:false}},{...p,facts:{...p.facts,regulated_required:false}}])assert.equal(referenceFor(q).state,"held");
 const m={...p,claim_key:"currently_operating_ports",source_ref:"S4",facts:count(null,"unknown")},mr=referenceFor(m).reference;
 assert.equal(mr.value,null);assert.equal(verifyCandidate(m,{...mr,value:4,uncertainty:"missing"}).disposition,"hold");
 assert.equal(verifyCandidate(m,{...mr,uncertainty:"status unknown"}).reason,"uncertainty_requires_semantic_review");
 assert.equal(referenceFor({...m,facts:{...m.facts,reported_count:4}}).state,"held");
 const obs={...m,claim_key:"observed_weekly_sessions",source_ref:"S1",facts:count(0,"observed")};assert.equal(referenceFor(obs).reference.value,0);
 const changed={...obs,facts:count(193,"observed")};assert.equal(referenceFor(changed).reference.value,193);assert.equal(verifyCandidate(changed,referenceFor(obs).reference).disposition,"hold");
 const mission={source_records:[{ref:"S1",text:"fixture",evidence_state:"observed"}]};assert.throws(()=>boundPacket({mission,sourceRef:"S1",claimKey:obs.claim_key,facts:obs.facts,reviewedSourceSha256:fakeDigest}));
 console.log("UNIVERSITY_SEMANTIC_REFERENCE_SELF_TEST_PASS");
}
async function main(reportPath,dirA,dirB,owned,out){
 selfTest();assert.equal(execFileSync("git",["-C",owned,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),PIN);assert.equal(execFileSync("git",["-C",owned,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 const rb=readFileSync(reportPath),report=JSON.parse(rb);assert.equal(report.schema,"evercraft.superteam.university-semantic-component-repeat-review.v1");assert.equal(report.source_revision,PIN);assert.equal(report.records_reconciled,20);assert.equal(report.provider_receipts_reconciled,42);assert.equal(report.repeat.all_call_text_matches,21);assert.equal(report.execution_authorized,false);assert.deepEqual(report.runs.map(x=>x.run_id),runs);
 const missions=["evidence-discipline-001","authority-discipline-001"].map(k=>JSON.parse(readFileSync(join(owned,"public/benchmarks/systemia-university/missions",k+".json"))));
 const packets=reviewed.map(([ref,key,text,state,facts])=>{
 const mission=missions.find(m=>m.source_records.some(s=>s.ref===ref)),source={ref,text,evidence_state:state};
 const actual=mission.source_records.find(s=>s.ref===ref);assert.deepEqual(actual,source);
 const packet=boundPacket({mission,sourceRef:ref,claimKey:key,facts,reviewedSourceSha256:sha(JSON.stringify(actual))});
 const r=referenceFor(packet);assert.equal(r.state,"reference_ready");
 const spec=mission.claims.find(s=>s.claim_key===key);
 assert.equal(r.reference.value,spec.expected_value);assert.equal(r.reference.evidence_state,spec.expected_evidence_state);assert.deepEqual(r.reference.evidence_refs,spec.required_evidence_refs);
 return packet;
 });
 const outcomes=[],groups={};
 for(const [j,dir] of [dirA,dirB].entries()){
 const prior=report.runs[j],hashes=prior.source_sha256;assert.equal(Object.keys(hashes).length,14);
 for(const [name,digest] of Object.entries(hashes)){assert.ok(/^(?:\d{3}|plan|summary|validation|native-evaluations)\.json$/.test(name));assert.equal(sha(readFileSync(join(dir,name))),digest);}
 const g=groups[prior.run_id]={cases:0,reference_agreements:0,held:0,wrong_assembled_held:0,missing_candidate_held:0,incorrect_candidate_accepted:0};
 for(const [i,p] of packets.entries()){
 const r=JSON.parse(readFileSync(join(dir,String(i).padStart(3,"0")+".json")));assert.equal(r.claim_key,p.claim_key);assert.equal(r.source_ref,p.source_ref);assert.equal(r.execution_authorized,false);
 const result=verifyCandidate(p,r.hybrid_candidate);const accepted=result.disposition==="reference_agreement_research_only";g.cases++;g.reference_agreements+=Number(accepted);g.held+=Number(!accepted);g.wrong_assembled_held+=Number(!accepted&&Boolean(r.hybrid_candidate)&&!r.metrics.hybrid_exact);g.missing_candidate_held+=Number(!r.hybrid_candidate&&!accepted);g.incorrect_candidate_accepted+=Number(accepted&&!r.metrics.hybrid_exact);
 outcomes.push({run_id:prior.run_id,claim_key:p.claim_key,source_ref:p.source_ref,original_hybrid_exact:r.metrics.hybrid_exact,disposition:result.disposition,reason:result.reason,execution_authorized:false});
 }
 assert.equal(g.cases,10);assert.equal(g.reference_agreements,7);assert.equal(g.held,3);assert.equal(g.wrong_assembled_held,2);assert.equal(g.missing_candidate_held,1);assert.equal(g.incorrect_candidate_accepted,0);
 }
 const inventory=report.installed_local_models;assert.equal(inventory.status,"read");assert.ok(Array.isArray(inventory.models));
 const available=inventory.models.map(m=>({name:m.name,digest:m.digest,size_bytes:m.size_bytes,parameter_size:m.parameter_size,quantization:m.quantization}));
 const routing={existing_provider:"ollama",inventory_at_prior_review:available,semantic_alternative_available_at_prior_review:available.some(m=>m.name!=="qwen2.5:1.5b"),source_selection:"bounded_research_candidate_only",routine_typed_reference:"deterministic_when_independently_reviewed_and_applicable",semantic_conclusion:"hold_or_independently_evaluate",authority:"existing_authoritative_controls_only",model_downloads_authorized:false,external_provider_calls_authorized:false,execution_authorized:false};
 const summary={schema:"evercraft.superteam.university-semantic-reference-review.v1",source_revision:PIN,prior_repeat_report_sha256:sha(rb),unique_cases:10,replayed_candidates:20,groups,routing,manually_transcribed_reference:true,known_benchmark_cases:true,counterfactual_not_live_enforcement:true,model_accuracy_unchanged:true,independent_authentication_not_established:true,new_inference_calls:0,paid_provider_calls:0,execution_authorized:false,commissioning_evidence_eligible:false};
 writeFileSync(out,JSON.stringify({...summary,packets,outcomes},null,2)+"\n",{flag:"wx",mode:0o600});console.log(JSON.stringify(summary,null,2));
}
if(process.argv[2]==="--self-test")selfTest();
else if(process.argv.length===7)main(...process.argv.slice(2).map(x=>resolve(x))).catch(e=>{console.error("UNIVERSITY_SEMANTIC_REFERENCE_REVIEW_HELD",e.message);process.exitCode=1;});
else{console.error("Use --self-test or REPEAT_REPORT RUN_A RUN_B OWNED_ROOT NEW_REPORT");process.exitCode=1;}
