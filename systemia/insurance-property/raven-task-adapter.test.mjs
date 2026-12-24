import test from "node:test";
import assert from "node:assert/strict";
import {planInsuranceTask,prepareQuoteReview,buildInsuranceMissionRequest,planThroughSystemia,reviewAgencyQueue,planSelectedAgencyTask,prepareAgencyContactDraft,reviewAccountNoteEvidence} from "./raven-task-adapter.mjs";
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

const queueNow="2026-12-24T18:00:00Z";
const queueItem=(id,kind="correspondence_draft",extra={})=>({request:{...req,task_id:id,kind},...extra});
const reviewQueue=items=>reviewAgencyQueue({tenant_ref:req.tenant_ref,as_of:queueNow,items});
const doneEvidence={prepared_ref:"prep_fixture_01",authorization_ref:"auth_fixture_01",action_ref:"action_fixture_01",action_at:"2026-12-24T17:00:00Z"};
test("daily queue ranks overdue cancellation and missing notes before ordinary quote preparation",()=>{
 const r=reviewQueue([queueItem("quote_fixture","quote_preparation"),queueItem("contact_fixture","correspondence_draft",doneEvidence),queueItem("cancel_fixture","cancellation_review",{due_at:"2026-12-24T16:00:00Z"})]);
 assert.deepEqual(r.rows.map(x=>x.task_id),["cancel_fixture","contact_fixture","quote_fixture"]);
 assert.equal(r.counts.account_note_required,1);assert.equal(r.execution_authorized,false);
});
test("prepared and authorized declarations are never action or documentation evidence",()=>{
 const r=reviewQueue([queueItem("draft_fixture","correspondence_draft",{prepared_ref:"prep_fixture_02",authorization_ref:"auth_fixture_02"})]);
 assert.equal(r.rows[0].stage,"authorization_declared");assert.equal(r.counts.documentation_declared,0);assert.equal(r.receipt_authentication_verified,false);
});
test("note declaration must bind exact action and cannot grant completion authority",()=>{
 const item=queueItem("note_fixture","renewal_review",{...doneEvidence,note_ref:"note_fixture_01",note_for_action_ref:"action_fixture_01"});
 assert.equal(reviewQueue([item]).rows[0].stage,"documentation_declared");
 assert.equal(reviewQueue([{...item,note_for_action_ref:"unrelated_action"}]).rows[0].stage,"evidence_conflict");
 assert.equal(reviewQueue([item]).crm_write_authorized,false);
});
test("queue refuses cross-tenant, conflicting duplicate, reused receipt and free text",()=>{
 const a=queueItem("fixture_task_a","renewal_review",doneEvidence);
 assert.equal(reviewQueue([a,a]).rows.length,1);
 assert.throws(()=>reviewQueue([a,{...a,due_at:queueNow}]),/conflicting_task_snapshot/);
 assert.throws(()=>reviewQueue([a,queueItem("fixture_task_b","renewal_review",doneEvidence)]),/reused_agency_receipt/);
 assert.throws(()=>reviewQueue([{...a,request:{...a.request,tenant_ref:"other_tenant"}}]),/cross_tenant_snapshot/);
 assert.throws(()=>reviewQueue([{...a,contact_text:"not allowed"}]),/invalid_agency_queue_item/);
});
test("inconsistent or future action declarations cannot close a task",()=>{
 assert.equal(reviewQueue([queueItem("broken_fixture","renewal_review",{action_ref:"action_fixture_02",action_at:queueNow})]).rows[0].stage,"evidence_conflict");
 assert.throws(()=>reviewQueue([queueItem("future_fixture","renewal_review",{...doneEvidence,action_at:"2026-12-25T00:00:00Z"})]),/invalid_agency_queue_evidence/);
});
test("queue output excludes context and receipt references and remains review-only",()=>{
 const r=reviewQueue([queueItem("context_fixture","renewal_review",doneEvidence)]);
 const s=JSON.stringify(r);for(const v of [req.private_context_ref,req.tenant_ref,...Object.values(doneEvidence).slice(0,3)])assert.ok(!s.includes(v));
 assert.equal(r.worker_started,false);assert.equal(r.snapshot_completeness_verified,false);
});

test("queue rejects duplicate task IDs pointing to different private context",()=>{
 const x=queueItem("context_fixture_a","renewal_review");
 assert.throws(()=>reviewQueue([x,{...x,request:{...x.request,private_context_ref:"different_context"}}]),/conflicting_task_snapshot/);
});
test("mission work identity is stable per tenant and task and distinct across tenants",()=>{
 const key=x=>buildInsuranceMissionRequest(x).tasks[0].work_key;
 assert.equal(key(req),key({...req}));
 assert.notEqual(key(req),key({...req,tenant_ref:"other_tenant"}));
 assert.notEqual(key(req),key({...req,task_id:"another_task"}));
 assert.ok(!key(req).includes(req.tenant_ref));
});
const selectQueue=(items,id,now=queueNow)=>planSelectedAgencyTask({tenant_ref:req.tenant_ref,as_of:queueNow,items},id,{now:new Date(now)});
test("explicit queue selection uses canonical Systemia route with no execution authority",async()=>{
 const a=queueItem("fixture_select_a","renewal_review"),b=queueItem("fixture_select_b","quote_preparation");
 const r=await selectQueue([a,b],"fixture_select_b");
 assert.equal(r.disposition,"review_only_control_plane_plan");assert.equal(r.plan.receipt.task_count,1);
 assert.equal(r.plan.dispatch[0].work_key,buildInsuranceMissionRequest(b.request).tasks[0].work_key);
 assert.ok(r.plan.dispatch[0].hold);assert.equal(r.plan.receipt.execution_authority_granted,false);
 assert.equal(r.worker_started,false);assert.equal(r.receipt_authentication_verified,false);
});
test("prepared or acted work and unauthenticated note task cannot be restarted by queue",async()=>{
 for(const item of [queueItem("fixture_prepared","renewal_review",{prepared_ref:"fixture_prep_01"}),queueItem("fixture_contact","renewal_review",doneEvidence),queueItem("fixture_note","account_note_draft")]){
  const r=await selectQueue([item],item.request.task_id);
  assert.equal(r.disposition,"reconcile_before_planning");assert.equal(r.plan,null);assert.equal(r.execution_authorized,false);
 }
});
test("stale, future or missing selections fail closed",async()=>{
 const a=queueItem("fixture_selected","renewal_review");
 await assert.rejects(()=>selectQueue([a],a.request.task_id,"2026-12-24T18:16:00Z"),/stale_or_future/);
 await assert.rejects(()=>selectQueue([a],a.request.task_id,"2026-12-24T17:59:00Z"),/stale_or_future/);
 await assert.rejects(()=>selectQueue([a],"missing_task"),/selected_task_missing/);
});

test("fixed bilingual drafts preserve review and no-contact boundaries in all scenarios",()=>{
 for(const scenario of ["cancellation_notice","renewal_documents","billing_review","quote_followup"]){
  const r=prepareAgencyContactDraft({scenario,language:"both",channel:"email"});
  assert.ok(r.drafts.en.startsWith("Hello"));assert.ok(r.drafts.es.startsWith("Hola"));
  assert.ok(r.required_fact_checks.includes("agency_approved_cc_and_recipient_review"));
  assert.equal(r.send_authorized,false);assert.equal(r.contact_authorized,false);
  assert.equal(r.facts_verified,false);assert.equal(r.translation_independently_verified,false);
  assert.equal(r.account_note_written,false);assert.equal(r.coverage_or_reinstatement_decision,null);
 }
});
test("cancellation and billing drafts require actual available options, no guarantees",()=>{
 const c=prepareAgencyContactDraft({scenario:"cancellation_notice",language:"es",channel:"sms"});
 assert.deepEqual(Object.keys(c.drafts),["es"]);assert.ok(c.required_fact_checks.includes("effective_deadline_and_timezone"));
 assert.ok(c.required_fact_checks.includes("actually_available_options"));
 const b=prepareAgencyContactDraft({scenario:"billing_review",language:"en",channel:"spoken"});
 assert.ok(b.required_fact_checks.includes("provider_confirmed_payment_options"));
 assert.equal(b.spoken_audio_authorized,false);
 assert.equal(b.post_contact_requirement,"reconcile_actual_outcome_and_account_note");
});
test("contact draft accepts no arbitrary customer text, email addresses, amounts or send overrides",()=>{
 const base={scenario:"renewal_documents",language:"both",channel:"email"};
 for(const extra of [{name:"Synthetic Person"},{recipient:"synthetic@example.invalid"},{balance:10},{send_authorized:true},{scenario:"bind_policy"},{language:"unknown"},{channel:"auto_call"}]){
  assert.throws(()=>prepareAgencyContactDraft({...base,...extra}),/invalid_agency_contact_draft/);
 }
});

import {createHash as accountNoteHash} from "node:crypto";
function noteFixture(){
 const task_id="fixture_contact_task",tenant_ref="fixture_tenant",private_context_ref="fixture_context",subject_ref="contact:fixture_subject";
 const action_ref="ix_fixture_action_01",occurred_at="2026-12-24T16:00:00.000Z";
 const snapshot={tenant_ref,as_of:"2026-12-24T18:00:00.000Z",items:[{request:{schema:"evercraft.insurance.task.v1",task_id,tenant_ref,private_context_ref,kind:"correspondence_draft"},prepared_ref:"fixture_prepared",authorization_ref:"fixture_authorized",action_ref,action_at:occurred_at}]};
 const body={schema:"evercraft.interaction-ledger.event.v1",event_id:action_ref,idempotency_key:"fixture_idempotency",subject_ref,channel:"email",direction:"outbound",event_type:"message",content_fingerprint:null,commitment_ref:null,due_at:null,evidence_ref:"fixture_provider_reference",occurred_at,recorded_at:"2026-12-24T16:01:00.000Z",raw_message_body_stored:false};
 const sign=b=>({...b,receipt_hash:"sha256:"+accountNoteHash("sha256").update(JSON.stringify(b)).digest("hex")});
 const event=sign(body),binding={tenant_ref,task_id,private_context_ref,subject_ref,event_hash:event.receipt_hash};
 return {input:{snapshot,task_id,binding,event},body,sign};
}
test("account-note evidence comparison matches canonical event digest without claiming authenticity or contact",()=>{
 const {input}=noteFixture(),r=reviewAccountNoteEvidence(input);
 assert.equal(r.event_hash_matches_supplied_binding,true);assert.equal(r.event_binding_matches,true);
 assert.equal(r.receipt_authentication_verified,false);assert.equal(r.provider_outcome_verified,false);assert.equal(r.actual_contact_completed_verified,false);
 assert.equal(r.account_note_draft,null);assert.equal(r.account_note_written,false);assert.equal(r.crm_write_authorized,false);assert.equal(r.execution_authorized,false);
 for(const secret of [input.binding.tenant_ref,input.binding.subject_ref,input.binding.private_context_ref,input.event.evidence_ref,input.event.receipt_hash])assert.ok(!JSON.stringify(r).includes(secret));
});
test("account-note comparison denies mismatched tenant/task/subject/time/digest and raw payload",()=>{
 const {input,body,sign}=noteFixture();
 for(const binding of [{...input.binding,tenant_ref:"other_tenant"},{...input.binding,task_id:"different_task"},{...input.binding,subject_ref:"contact:other_subject"},{...input.binding,event_hash:"sha256:"+"a".repeat(64)}])assert.throws(()=>reviewAccountNoteEvidence({...input,binding}),/account_note_/);
 for(const edit of [{occurred_at:"2026-12-24T15:00:00.000Z"},{recorded_at:"2026-12-24T19:00:00.000Z"},{direction:"inbound"},{event_type:"note"},{event_id:"different_action"},{raw_message_body_stored:true},{raw_body:"fixture_text"}]){
  const event=sign({...body,...edit});assert.throws(()=>reviewAccountNoteEvidence({...input,event,binding:{...input.binding,event_hash:event.receipt_hash}}),/account_note_event_mismatch/);
 }
 assert.throws(()=>reviewAccountNoteEvidence({...input,event:{...input.event,channel:"sms"}}),/account_note_event_integrity_mismatch/);
});
test("account-note review cannot reopen a documented or unperformed task",()=>{
 const {input}=noteFixture();
 const completed={...input.snapshot,items:[{...input.snapshot.items[0],note_ref:"fixture_note_ref",note_for_action_ref:input.event.event_id}]};
 assert.throws(()=>reviewAccountNoteEvidence({...input,snapshot:completed}),/account_note_review_not_eligible/);
 const unprepared={...input.snapshot,items:[{request:input.snapshot.items[0].request}]};
 assert.throws(()=>reviewAccountNoteEvidence({...input,snapshot:unprepared}),/account_note_review_not_eligible/);
});

test("adversarial agent records cannot inject authority through inherited, hidden or accessor properties",()=>{
 const fields=["authorization_refs","execution_authorized","emergency_direct_dispatch","worker_started"];
 for(const field of fields){
  assert.throws(()=>planInsuranceTask({...req,[field]:true}),/invalid_insurance_task/);
  const inherited=Object.assign(Object.create({[field]:true}),req);
  assert.throws(()=>planInsuranceTask(inherited),/invalid_insurance_task/);
  const hidden={...req};Object.defineProperty(hidden,field,{value:true,enumerable:false});
  assert.throws(()=>planInsuranceTask(hidden),/invalid_insurance_task/);
 }
 let reads=0;const accessor={...req};Object.defineProperty(accessor,"kind",{enumerable:true,get(){reads++;return "renewal_review";}});
 assert.throws(()=>planInsuranceTask(accessor),/invalid_insurance_task/);assert.equal(reads,0);
 const symbolic={...req,[Symbol("grant")]:true};assert.throws(()=>planInsuranceTask(symbolic),/invalid_insurance_task/);
 const nullPrototype=Object.assign(Object.create(null),req);assert.equal(planInsuranceTask(nullPrototype).execution_authorized,false);
});
test("adversarial queue envelope and item claims cannot bypass review or invoke getters",()=>{
 const item=queueItem("fixture_attack_01","renewal_review");
 const snapshot={tenant_ref:req.tenant_ref,as_of:queueNow,items:[item]};
 assert.throws(()=>reviewAgencyQueue({...snapshot,execution_authorized:true}),/invalid_agency_snapshot/);
 assert.throws(()=>reviewAgencyQueue(Object.assign(Object.create({execution_authorized:true}),snapshot)),/invalid_agency_snapshot/);
 const inherited=Object.assign(Object.create({authorization_ref:"forged_approval"}),item);
 assert.throws(()=>reviewAgencyQueue({...snapshot,items:[inherited]}),/invalid_agency_queue_item/);
 const hidden={...item};Object.defineProperty(hidden,"action_ref",{value:"forged_action"});
 assert.throws(()=>reviewAgencyQueue({...snapshot,items:[hidden]}),/invalid_agency_queue_item/);
 let reads=0;const accessor={...item};Object.defineProperty(accessor,"request",{enumerable:true,get(){reads++;return item.request;}});
 assert.throws(()=>reviewAgencyQueue({...snapshot,items:[accessor]}),/invalid_agency_queue_item/);assert.equal(reads,0);
});
test("adversarial calendar rollover is not valid queue evidence",async()=>{
 const item=queueItem("fixture_calendar","renewal_review");
 for(const bad of ["2026-02-30T00:00:00Z","2026-12-23T24:00:00Z","2026-04-31T00:00:00.000Z"]){
  assert.throws(()=>reviewAgencyQueue({tenant_ref:req.tenant_ref,as_of:bad,items:[item]}),/invalid_agency_snapshot/);
  assert.throws(()=>reviewQueue([{...item,due_at:bad}]),/invalid_agency_queue_evidence/);
  assert.throws(()=>reviewQueue([{...item,...doneEvidence,action_at:bad}]),/invalid_agency_queue_evidence/);
  await assert.rejects(()=>planSelectedAgencyTask({tenant_ref:req.tenant_ref,as_of:bad,items:[item]},item.request.task_id),/invalid_agency_snapshot/);
 }
 assert.equal(reviewQueue([{...item,due_at:"2028-02-29T00:00:00Z"}]).rows.length,1);
});
