import test from "node:test";
import assert from "node:assert/strict";
import {planInsuranceTask,prepareQuoteReview,buildInsuranceMissionRequest,planThroughSystemia} from "./raven-task-adapter.mjs";
import {makeDossier,projectQuote,GENERAL_PROFILE} from "./quote-workflow.mjs";
const req={schema:"evercraft.insurance.task.v1",task_id:"synthetic_task",tenant_ref:"synthetic_tenant",private_context_ref:"synthetic_context",kind:"quote_preparation"};
const dossier=()=>makeDossier({schema:"evercraft.insurance.yakima-research.v1",retrieved_at:"2026-12-22T00:00:00Z",identity:{status:"parcel_candidate",source_ref:"synthetic:parcel",parcel:{ASSESSOR_N:"12345678901",SITUS_ADDR:"100 Synthetic Ave",SITUS_CITY:"Toppenish"}},assessor:{characteristics:{status:"single_record_candidate",source_ref:"synthetic:assessor",records:[{YEAR_BLT:1972}]}}});
test("candidate never grants execution",()=>{const p=planInsuranceTask(req);assert.equal(p.execution_authorized,false);assert.equal(p.worker_started,false);assert.equal(p.admission_state,"not_admitted");assert.ok(p.required_controls.includes("sentinel_spawn_boundary"));});
test("quote requires private delegation and verified template",()=>{const p=planInsuranceTask(req);assert.ok(p.required_controls.includes("human_granted_draft_delegation"));assert.ok(p.required_controls.includes("verified_carrier_profile"));assert.ok(p.prohibited_actions.includes("bind_coverage"));});
test("no arbitrary action or sensitive payload",()=>{assert.throws(()=>planInsuranceTask({...req,kind:"bind_coverage"}));assert.throws(()=>planInsuranceTask({...req,transcript:"not permitted"}));assert.throws(()=>planInsuranceTask({...req,private_context_ref:"100 Synthetic Ave"}));});
test("read-only billing cannot send or modify",()=>{const p=planInsuranceTask({...req,kind:"billing_review"});assert.equal(p.mode,"private_read_only");assert.ok(p.prohibited_actions.includes("change_policy"));assert.ok(p.prohibited_actions.includes("send_message"));});
test("public research still requires authority and no spawn",()=>{const p=planInsuranceTask({...req,kind:"property_research"});assert.equal(p.mode,"public_evidence");assert.ok(p.required_controls.includes("execution_gate"));assert.equal(p.execution_authorized,false);});
test("quote review reuses sourced property candidate without authorizing fill",()=>{const d=dossier(),r=prepareQuoteReview({dossier:d,workflow:projectQuote(d,GENERAL_PROFILE)});assert.equal(r.fields.find(x=>x.field==="year_built").candidate_value,1972);assert.equal(r.fields.find(x=>x.field==="purchase_date").candidate_value,null);assert.equal(r.carrier_fill_authorized,false);});
test("changed answer cannot pass dossier reconciliation",()=>{const d=dossier(),w=projectQuote(d,GENERAL_PROFILE);w.pages[0].questions.find(x=>x.field==="year_built").value=2000;const r=prepareQuoteReview({dossier:d,workflow:w});assert.equal(r.fields.find(x=>x.field==="year_built").candidate_value,null);});
test("caller-supplied profile cannot grant carrier fill",()=>{const d=dossier(),w=projectQuote(d,GENERAL_PROFILE);w.verification="verified";const r=prepareQuoteReview({dossier:d,workflow:w});assert.equal(r.template_verification,"unverified");assert.equal(r.carrier_fill_authorized,false);});

test("maps task to canonical Systemia contract with no authorization refs",()=>{const p=buildInsuranceMissionRequest(req);assert.equal(p.tasks[0].product_key,"raven-nexus");assert.equal(p.tasks[0].action_scope,"quote.prepare");assert.equal(p.tasks[0].human_gate_required,true);assert.equal(p.tasks[0].execution_gate_required,true);assert.equal(p.tasks[0].authorization_refs.length,0);assert.equal(p.direct_specialist_dispatch,false);});
test("does not accept caller-supplied authorization or execution overrides",()=>{assert.throws(()=>buildInsuranceMissionRequest({...req,authorization_refs:["fake"]}));assert.throws(()=>buildInsuranceMissionRequest({...req,emergency_direct_dispatch:true}));});
test("different tenant stays in its own private context reference",()=>{const p=buildInsuranceMissionRequest({...req,tenant_ref:"synthetic_other_tenant"});assert.ok(p.context_refs.includes("insurance-tenant:synthetic_other_tenant"));assert.ok(!p.context_refs.includes("insurance-tenant:synthetic_tenant"));});
test("canonical control plane evaluates insurance proposal without granting execution",async()=>{const p=await planThroughSystemia(req,{now:new Date("2026-12-22T00:00:00Z")});assert.equal(p.receipt.authority,"systemia-organism");assert.equal(p.receipt.execution_authority_granted,false);assert.equal(p.receipt.direct_specialist_dispatch_granted,false);assert.ok(p.dispatch[0].hold);assert.equal(p.dispatch[0].execution_gate_required,true);});

test("renewal planning preserves document requirements and holds contact and carrier writes",()=>{
 const p=planInsuranceTask({...req,kind:"renewal_review"});
 assert.equal(p.mode,"private_read_only");assert.ok(p.steps.includes("compare_expiring_and_renewal_terms"));
 assert.ok(p.steps.includes("identify_required_signatures_and_documents"));
 assert.ok(p.required_controls.includes("post_contact_account_note_reconciliation"));
 assert.ok(p.prohibited_actions.includes("sign_for_customer"));assert.ok(p.prohibited_actions.includes("send_message"));
 assert.equal(p.execution_authorized,false);
});
test("retention and correspondence require post-contact note reconciliation, not invented outcomes",()=>{
 for(const kind of ["cancellation_review","renewal_review","correspondence_draft"]){
  const p=planInsuranceTask({...req,kind});assert.ok(p.steps.includes("require_account_note_after_actual_contact"));
  assert.ok(p.prohibited_actions.includes("fabricate_contact_outcome"));assert.ok(p.prohibited_actions.includes("write_account_note"));
 }
});
test("account note draft requires actual completed-action receipt without writing CRM",()=>{
 const p=planInsuranceTask({...req,kind:"account_note_draft"});
 assert.ok(p.required_controls.includes("actual_completed_action_receipt"));assert.ok(p.required_controls.includes("no_fabricated_contact_outcome"));
 assert.ok(p.prohibited_actions.includes("write_account_note"));assert.equal(p.execution_authorized,false);
 assert.throws(()=>planInsuranceTask({...req,kind:"account_note_draft",contact_outcome:"invented"}));
 const m=buildInsuranceMissionRequest({...req,kind:"account_note_draft"});assert.equal(m.tasks[0].action_scope,"account.note.draft");assert.deepEqual(m.tasks[0].authorization_refs,[]);
});
test("Raven quote handoff rejects forged identity and missing candidate timestamps",()=>{
 const d=dossier(),w=projectQuote(d,GENERAL_PROFILE);
 delete d.fields.year_built.retrieved_at;
 assert.equal(prepareQuoteReview({dossier:d,workflow:w}).fields.find(x=>x.field==="year_built").candidate_value,null);
 d.identity_status="ambiguous";
 assert.ok(prepareQuoteReview({dossier:d,workflow:w}).fields.every(x=>x.candidate_value===null));
});
