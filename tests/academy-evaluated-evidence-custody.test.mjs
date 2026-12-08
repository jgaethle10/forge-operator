import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {createRavenTeamReviewExecutor} from "../systemia/raven/team-review-runtime.mjs";
import {classifyResearchEvidence} from "../systemia/university/evaluated-research-evidence.mjs";
import {preserveEvaluatedEvidence,readEvaluatedEvidence} from "../systemia/university/evaluated-evidence-custody.mjs";
const request=()=>({schema:"evercraft.nexus.team-review.request.v1",request_id:"fixture",mission_key:"fixture",work_key:"fixture",work_type:"research",requested_team:"commissioned",review_profile:"academy_research_v1",objective:"Synthetic private objective",experimental_plan:{schema:"evercraft.research.experimental-plan.v1",geometry:"vertical_sided_water_container",factors:{area_cm2:"varied",depth_cm:"fixed",volume_cm3:"fixed"},conditions:[{area_cm2:100,depth_cm:1,volume_cm3:100},{area_cm2:200,depth_cm:1,volume_cm3:100}],metrics:["mass_loss_rate_g_per_h"],replicates_per_condition:1,environment:{temperature:"controlled",humidity:"unknown",airflow:"unknown"}},constraints:Object.fromEntries(["internal_analysis_only","read_only","no_external_messages","no_publication","no_deployment","no_purchase","no_payment","no_account_changes","no_credential_return","local_only"].map(k=>[k,true]))});
async function setup(t,failedRole){
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),"evaluated-custody-")));
 fs.chmodSync(root,0o700);
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const q=request();
 const execute=createRavenTeamReviewExecutor({inferenceAdapter:{local_only_constraint_supported:true,async infer(x){
 if(x.role===failedRole)throw Error("synthetic abort");
 return {text:"Synthetic private model draft",provider:"ollama"};
 }}});
 const result=await execute(q);
 const evaluated=classifyResearchEvidence(q,result);
 return {root,request:q,result,evaluated,ownerAuthorized:true};
}
const fileFor=a=>path.join(a.root,a.evaluated.receipt_hash.slice(7)+".json");
test("explicit private custody writes only evaluated metadata and verifies exact source readback",async t=>{
 const a=await setup(t);const before=JSON.stringify([a.request,a.result]);
 const created=preserveEvaluatedEvidence(a);
 assert.equal(created.status,"created");
 assert.equal(created.trusted_memory_admission,false);
 assert.equal(created.entries,11);
 const raw=fs.readFileSync(fileFor(a),"utf8");
 assert.ok(!raw.includes("Synthetic private objective"));
 assert.ok(!raw.includes("Synthetic private model draft"));
 assert.equal(fs.statSync(fileFor(a)).mode&0o777,0o600);
 assert.deepEqual(readEvaluatedEvidence({...a,receiptHash:created.receipt_hash}),a.evaluated);
 assert.equal(JSON.stringify([a.request,a.result]),before);
});
test("duplicate custody is idempotent, never overwrites existing bytes",async t=>{
 const a=await setup(t);preserveEvaluatedEvidence(a);
 const file=fileFor(a),before=fs.statSync(file),bytes=fs.readFileSync(file);
 assert.equal(preserveEvaluatedEvidence(a).status,"reused");
 assert.equal(fs.statSync(file).ino,before.ino);
 assert.deepEqual(fs.readFileSync(file),bytes);
 assert.equal(fs.readdirSync(a.root).length,1);
});
test("missing explicit authorization has no filesystem side effects",async t=>{
 const a=await setup(t);
 assert.throws(()=>preserveEvaluatedEvidence({...a,ownerAuthorized:false}),/authorization_required/);
 assert.deepEqual(fs.readdirSync(a.root),[]);
});
test("unsafe root permissions and relative root rejected",async t=>{
 const a=await setup(t);fs.chmodSync(a.root,0o755);
 assert.throws(()=>preserveEvaluatedEvidence(a),/unsafe_root/);
 assert.throws(()=>preserveEvaluatedEvidence({...a,root:"relative"}),/absolute_normalized_root_required/);
 assert.deepEqual(fs.readdirSync(a.root),[]);
});
test("symlink root and record rejected without following target",async t=>{
 const a=await setup(t);
 const child=path.join(a.root,"child");fs.mkdirSync(child,{mode:0o700});
 const link=path.join(a.root,"link");fs.symlinkSync(child,link);
 assert.throws(()=>preserveEvaluatedEvidence({...a,root:link}),/unsafe_root/);
 const target=path.join(a.root,"target");fs.writeFileSync(target,"untouched",{mode:0o600});
 fs.symlinkSync(target,fileFor(a));
 assert.throws(()=>preserveEvaluatedEvidence(a));
 assert.equal(fs.readFileSync(target,"utf8"),"untouched");
});
test("tampered custody record is rejected, not repaired or overwritten",async t=>{
 const a=await setup(t);preserveEvaluatedEvidence(a);
 const file=fileFor(a);fs.writeFileSync(file,"{}");
 assert.throws(()=>preserveEvaluatedEvidence(a),/record_mismatch/);
 assert.throws(()=>readEvaluatedEvidence({...a,receiptHash:a.evaluated.receipt_hash}),/record_mismatch/);
 assert.equal(fs.readFileSync(file,"utf8"),"{}");
});
test("unsafe record permissions or oversized record fail closed",async t=>{
 const a=await setup(t);preserveEvaluatedEvidence(a);
 const file=fileFor(a);fs.chmodSync(file,0o644);
 assert.throws(()=>readEvaluatedEvidence({...a,receiptHash:a.evaluated.receipt_hash}),/unsafe_record/);
 fs.chmodSync(file,0o600);fs.writeFileSync(file,Buffer.alloc(256*1024+1));
 assert.throws(()=>preserveEvaluatedEvidence(a),/unsafe_record/);
});
test("wrong source or path-like receipt never resolves a record",async t=>{
 const a=await setup(t);preserveEvaluatedEvidence(a);
 assert.throws(()=>readEvaluatedEvidence({...a,receiptHash:"../other"}),/source_binding_mismatch/);
 assert.throws(()=>readEvaluatedEvidence({...a,request:{...a.request,objective:"changed"},receiptHash:a.evaluated.receipt_hash}),/source_binding_mismatch/);
});
test("blocked run is stored only as diagnostic evidence, not a successful receipt",async t=>{
 const a=await setup(t,"evidence");const saved=preserveEvaluatedEvidence(a);
 const record=readEvaluatedEvidence({...a,receiptHash:saved.receipt_hash});
 assert.equal(record.source_receipt_sha256,null);
 assert.equal(record.integrity,"partial_evidence_no_completion_receipt");
 assert.equal(record.entries.at(-1).reuse,"diagnostic_only");
 assert.equal(record.trusted_memory_admission,false);
});
test("corrupt source is rejected before any custody writes",async t=>{
 const a=await setup(t);a.result.summary+=" altered";
 assert.throws(()=>preserveEvaluatedEvidence(a),/evaluated_research_evidence:/);
 assert.deepEqual(fs.readdirSync(a.root),[]);
});
