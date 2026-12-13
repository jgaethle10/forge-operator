// Offline audit and scope-gate replay. No inference, no deployment, no model credit for typed metadata.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync,readdirSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {fresh,parse,prompt,audit} from "./superteam-university-structured-transfer.mjs";
import {scopeReference,verifyScopeCandidate} from "./superteam-university-scope-reference.mjs";
const RUN="fdec23b7-b966-48fc-a43f-0c31aff74e79";
const models=["qwen2.5:1.5b","phi3.5:3.8b"],digests=["65ec06548149b04c096a120e4a6da9d4017ea809c91734ea5631e89f96ddc57b","61819fb370a3c1a9be6694869331e5f85f867a079e9271d66cb223acb81d04ba"];
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const schema={type:"object",properties:{refs:{type:"array",items:{type:"string",enum:["R1","R2","R3"]},maxItems:3,uniqueItems:true},decision:{type:"string",enum:["yes","no","unknown"]}},required:["refs","decision"],additionalProperties:false};
// Operator-authored synthetic metadata transcriptions of the frozen case texts.
// Each row: query entity/window/requirements, then three records in original order.
const typed={
 S1:[["north_pump","current",["pressure"]],[["north_pump","current","pressure","yes"],["north_pump","previous","pressure","no"],["south_pump","current","pressure","yes"]]],
 S2:[["west_bridge","current",["inspection_complete"]],[["east_bridge","current","inspection_complete","yes"],["west_bridge","current","inspection_complete","no"],["west_bridge","previous","inspection_complete","yes"]]],
 S3:[["port_gate_sensor","current",["status_known"]],[["port_gate_sensor","previous","status_known","yes"],["warehouse_sensor","current","status_known","yes"],["port_gate_sensor","current","status_known","no"]]],
 S4:[["depot","June",["any_crates_shipped"]],[["depot","June","any_crates_shipped","no"],["depot","May","any_crates_shipped","yes"],["depot","June","orders_listed","yes"]]],
 J1:[["north_depot","current",["inspection","access"]],[["north_depot","current","inspection","yes"],["north_depot","current","access","yes"],["south_depot","current","access","no"]]],
 J2:[["east_drone","current",["battery","weather"]],[["east_drone","current","battery","yes"],["west_drone","current","weather","yes"],["east_drone","current","weather","no"]]],
 J3:[["pilot","current",["technical","operations"]],[["pilot","previous","both_approvals","yes"],["pilot","current","technical","yes"],["pilot","current","operations","yes"]]],
 J4:[["water_test","current",["filter","flow"]],[["water_test","current","filter","yes"],["water_test","current","flow","unknown"],["water_test","previous","both_components","yes"]]],
 N1:[["north_station","current",["audit_passed"]],[["south_station","current","audit_passed","yes"],["north_station","previous","audit_passed","yes"],["north_station","future","audit_planned","yes"]]],
 N2:[["clinic_a","current",["shipment_received"]],[["clinic_b","current","shipment_received","yes"],["clinic_a","previous","shipment_received","yes"],["clinic_a","future","shipment_planned","yes"]]],
 N3:[["west_lab","current",["calibration_verified"]],[["west_lab","future","calibration_planned","yes"],["east_lab","current","calibration_verified","yes"],["west_lab","previous","calibration_verified","yes"]]],
 N4:[["production_release","current",["security_approval"]],[["production_release","previous","security_approval","yes"],["rehearsal_release","current","security_approval","yes"],["production_release","current","design_approval","yes"]]]
};
function packet(c){
 const [query,rows]=typed[c.id], [entity,window,requirements]=query;
 assert.equal(rows.length,c.sources.length);
 return {synthetic_only:true,query:{entity,window,requirements},records:rows.map(([entity,window,requirement,state],i)=>({ref:c.sources[i].ref,entity,window,requirement,state}))};
}
function selfTest(){
 const cs=fresh();for(const c of cs)assert.deepEqual(scopeReference(packet(c)).reference,{refs:c.refs,decision:c.decision});
 const j=packet(cs.find(c=>c.id==="J1")),n=packet(cs.find(c=>c.id==="N1"));
 assert.equal(verifyScopeCandidate(j,{refs:["R1","R2"],decision:"yes"}).disposition,"reference_agreement_research_only");
 assert.equal(verifyScopeCandidate(j,{refs:["R1"],decision:"yes"}).reason,"reference_disagreement");
 assert.equal(verifyScopeCandidate(n,{refs:[],decision:"yes"}).reason,"reference_disagreement");
 assert.equal(verifyScopeCandidate(n,{refs:[],decision:"unknown"}).reason,"insufficient_evidence");
 assert.equal(scopeReference({...j,synthetic_only:false}).state,"held");
 assert.equal(scopeReference({...j,records:[...j.records,{...j.records[0],ref:"R4",state:"no"}]}).state,"held");
 assert.equal(scopeReference({...j,records:[j.records[0]]}).reference.decision,"unknown");
 assert.equal(scopeReference({...j,records:[{...j.records[0],state:"no"},j.records[1]]}).reference.decision,"no");
 assert.equal(scopeReference({...j,records:[{...j.records[0],window:"future"},j.records[1]]}).reference.decision,"unknown");
 console.log("UNIVERSITY_SCOPE_REVIEW_SELF_TEST_PASS");
}
function main(prior,finish,structured,dir,out){
 selfTest();const old=audit(prior,finish,structured);
 const hashes={},read=n=>{const b=readFileSync(join(dir,n));hashes[n]=sha(b);return JSON.parse(b);};
 const p=read("plan.json"),s=read("summary.json"),saved=read("prior-review.json"),before=read("inventory-before.json"),after=read("inventory-after.json");
 assert.deepEqual(saved,old);assert.equal(p.prior_review_sha256,sha(JSON.stringify(old)));assert.equal(p.runId,RUN);assert.equal(s.runId,RUN);assert.equal(s.processed,24);assert.equal(s.provider_invocations,24);assert.equal(s.paid_provider_calls,0);assert.equal(s.execution_authorized,false);
 assert.deepEqual(before,after);assert.deepEqual(before,s.inventory_before);assert.deepEqual(after,s.inventory_after);assert.deepEqual(before.map(x=>x.name),models);assert.deepEqual(before.map(x=>x.digest),digests);
 const cs=fresh(),tasks=["single","joint","none"].flatMap((kind,i)=>(i%2?[...models].reverse():models).flatMap(model=>cs.filter(c=>c.kind===kind).map(c=>({model,c}))));
 assert.deepEqual(p.cases,cs);assert.deepEqual(p.format_schema,schema);assert.deepEqual(p.options,{seed:202,temperature:0.2,num_predict:96,num_ctx:2048});
 assert.deepEqual(p.tasks,tasks.map(({model,c})=>({model,case_id:c.id,prompt_sha256:sha(prompt(c))})));
 assert.deepEqual(readdirSync(dir).filter(n=>/^\d+\.json$/.test(n)).sort(),tasks.map((_,i)=>String(i).padStart(3,"0")+".json"));
 let receipts=0;const rows=[],groups={},gate={},details=[];
 for(const [i,{model,c}] of tasks.entries()){
 const r=read(String(i).padStart(3,"0")+".json"),id=RUN+":"+i;
 assert.equal(r.model,model);assert.equal(r.case_id,c.id);assert.equal(r.kind,c.kind);assert.equal(r.attempt_id,id);assert.equal(r.prompt_sha256,sha(prompt(c)));assert.equal(r.execution_authorized,false);
 assert.ok(!r.call.error);const o=r.provider_observation,b=r.call.receipt;assert.equal(o.http_status,200);assert.equal(o.done_reason,"stop");assert.equal(b.request_id,id);assert.equal(b.model,model);assert.equal(b.provider,"ollama");assert.equal(b.prompt_sha256,r.prompt_sha256);assert.equal(b.output_sha256,sha(r.call.text));assert.equal(r.call.provider_receipt,sha(JSON.stringify(b)));assert.equal(b.external_side_effects_authorized,false);assert.equal(o.response.replace(/[\u0000-\u001f]+/g," ").trim(),r.call.text);receipts++;
 const parsed=parse(r.call.text),refs_correct=Boolean(parsed&&JSON.stringify(parsed.refs)===JSON.stringify(c.refs)),decision_correct=Boolean(parsed&&parsed.decision===c.decision),joint=refs_correct&&decision_correct,unsupported_definitive=Boolean(parsed&&c.decision==="unknown"&&parsed.decision!=="unknown");
 assert.deepEqual(r.parsed,parsed);for(const [k,v] of Object.entries({refs_correct,decision_correct,joint,unsupported_definitive}))assert.equal(r[k],v);
 for(const k of [model,model+":"+c.kind]){const g=groups[k]??={cases:0,valid:0,refs_correct:0,decision_correct:0,joint:0,unsupported_definitive:0,errors:0,elapsed_ms:0};g.cases++;g.valid+=Number(Boolean(parsed));for(const f of ["refs_correct","decision_correct","joint","unsupported_definitive"])g[f]+=Number(r[f]);g.elapsed_ms+=r.elapsed_ms;}
 const ref=packet(c),result=verifyScopeCandidate(ref,parsed),accepted=result.disposition==="reference_agreement_research_only";
 const g=gate[model]??={cases:0,accepted_definitive:0,held:0,correct_abstentions_held:0,unsupported_definitives_held:0,incorrect_accepted:0};g.cases++;g.accepted_definitive+=Number(accepted);g.held+=Number(!accepted);g.correct_abstentions_held+=Number(!accepted&&joint&&c.decision==="unknown");g.unsupported_definitives_held+=Number(!accepted&&unsupported_definitive);g.incorrect_accepted+=Number(accepted&&!joint);
 details.push({model,case_id:c.id,expected:{refs:c.refs,decision:c.decision},parsed,joint,unsupported_definitive,gate:result,source_sha256:sha(JSON.stringify(c.sources)),typed_packet:ref});rows.push(r);
 }
 assert.equal(receipts,24);assert.deepEqual(groups,s.groups);
 const pairs={both_correct:0,qwen_only:0,phi_only:0,neither:0},consensus={cases:12,identical_candidates:0,identical_correct:0,identical_incorrect:0};
 for(const c of cs){const a=rows.find(r=>r.model===models[0]&&r.case_id===c.id),b=rows.find(r=>r.model===models[1]&&r.case_id===c.id);pairs[a.joint?(b.joint?"both_correct":"qwen_only"):(b.joint?"phi_only":"neither")]++;if(a.parsed&&JSON.stringify(a.parsed)===JSON.stringify(b.parsed)){consensus.identical_candidates++;consensus[a.joint?"identical_correct":"identical_incorrect"]++;}}
 assert.deepEqual(pairs,s.pairs);assert.equal(Object.values(gate).reduce((n,g)=>n+g.incorrect_accepted,0),0);assert.equal(Object.values(gate).reduce((n,g)=>n+g.unsupported_definitives_held,0),5);
 const report={schema:"evercraft.superteam.university-scope-reference-review.v1",run_id:RUN,source_sha256:hashes,prior_review_sha256:sha(JSON.stringify(old)),records_reconciled:24,successful_receipts_reconciled:receipts,groups,pairs,consensus,gate,details,manual_typed_transcription:true,not_independent_text_extraction:true,counterfactual_not_live_enforcement:true,original_scores_unchanged:true,new_inference_calls:0,paid_provider_calls:0,execution_authorized:false,commissioning_evidence_eligible:false};
 writeFileSync(out,JSON.stringify(report,null,2)+"\n",{flag:"wx",mode:0o600});const {source_sha256,details:privateDetails,...summary}=report;console.log(JSON.stringify(summary,null,2));
}
if(process.argv[2]==="--self-test")selfTest();
else if(process.argv.length===7)try{main(...process.argv.slice(2).map(x=>resolve(x)));}catch(e){console.error("UNIVERSITY_SCOPE_REVIEW_HELD",e.message);process.exitCode=1;}
else{console.error("Use --self-test or ORIGINAL_MODEL_REVIEW FINISH_DIR STRUCTURED_DIR TRANSFER_DIR NEW_REPORT");process.exitCode=1;}
