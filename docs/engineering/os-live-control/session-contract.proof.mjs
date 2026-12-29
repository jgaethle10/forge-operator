// OS-LIVE-CONTROL-001: synthetic acceptance oracle only. No host input, I/O,
// model, networking, credentials, scheduler or production authorization.
import test from 'node:test';
import assert from 'node:assert/strict';

function fixture() {
  let now=0, epoch=1, active=true, frame=1, focus='demo', seq=0;
  const grant=Object.freeze({device:'synthetic-node', principal:'owner', app:'demo', expiry:100});
  const actions=new Set(['click','type','scroll']);
  const receipts=[]; let applied=0;
  function check(a) {
    if (!active || a.epoch!==epoch) return 'revoked';
    if (now>=grant.expiry) return 'expired';
    if (a.device!==grant.device || a.principal!==grant.principal || a.app!==grant.app) return 'scope';
    if (focus!==grant.app || a.frame!==frame) return 'stale_view';
    if (!Number.isSafeInteger(a.seq) || a.seq!==seq+1) return 'sequence';
    if (!actions.has(a.kind)) return 'unsupported';
    if (a.target!=='synthetic-field' || a.sensitive!==false || a.external!==false) return 'target';
    if (a.source!=='operator_intent') return 'untrusted_source';
    return 'allowed';
  }
  function record(status) { receipts.push({status,epoch,applied}); return status; }
  return {
    action: (patch={})=>({device:grant.device,principal:grant.principal,app:grant.app,epoch,frame,seq:seq+1,kind:'click',target:'synthetic-field',sensitive:false,external:false,source:'operator_intent',...patch}),
    propose(a) { const status=check(a); return status==='allowed'?Object.freeze({...a}):null; },
    commit(a) { if (!a) return record('no_proposal'); const status=check(a); if(status==='allowed'){seq=a.seq;applied++;frame++;} return record(status); },
    stop(){active=false;epoch++;}, takeover(){active=false;epoch++;},
    advance(ms){now+=ms;}, changeFrame(){frame++;}, changeFocus(){focus='other';},
    get applied(){return applied;}, get receipts(){return structuredClone(receipts);}
  };
}
const scenarios=[
 ['click',{},'allowed'],['type',{kind:'type'},'allowed'],['scroll',{kind:'scroll'},'allowed'],
 ['wrong device',{device:'other'},'scope'],['wrong principal',{principal:'other'},'scope'],['wrong app',{app:'other'},'scope'],
 ['wrong epoch',{epoch:0},'revoked'],['stale frame',{frame:0},'stale_view'],['future frame',{frame:9},'stale_view'],
 ['old sequence',{seq:0},'sequence'],['skipped sequence',{seq:2},'sequence'],['fractional sequence',{seq:1.1},'sequence'],
 ['shell unsupported',{kind:'shell'},'unsupported'],['send unsupported',{kind:'send'},'unsupported'],
 ['unknown target',{target:'other'},'target'],['sensitive target',{sensitive:true},'target'],['external target',{external:true},'target'],
 ['missing sensitivity classification',{sensitive:undefined},'target'],['screen instruction',{source:'screen_content'},'untrusted_source']
];
for(const [name,patch,expected] of scenarios) test(name,()=>{const f=fixture();assert.equal(f.commit(f.action(patch)),expected);assert.equal(f.applied,expected==='allowed'?1:0);});
for(const [name,mutate,expected] of [
 ['stop after proposal',f=>f.stop(),'revoked'],['takeover after proposal',f=>f.takeover(),'revoked'],
 ['expiry after proposal',f=>f.advance(100),'expired'],['focus changed after proposal',f=>f.changeFocus(),'stale_view'],
 ['frame changed after proposal',f=>f.changeFrame(),'stale_view']
]) test(name,()=>{const f=fixture();const p=f.propose(f.action());assert.ok(p);mutate(f);assert.equal(f.commit(p),expected);assert.equal(f.applied,0);});
test('duplicate proposal cannot apply twice',()=>{const f=fixture();const p=f.propose(f.action());assert.equal(f.commit(p),'allowed');assert.equal(f.commit(p),'stale_view');assert.equal(f.applied,1);});
test('new frame and next sequence permit another action',()=>{const f=fixture();assert.equal(f.commit(f.propose(f.action())),'allowed');assert.equal(f.commit(f.propose(f.action())),'allowed');assert.equal(f.applied,2);});
test('proposal rejection cannot mutate',()=>{const f=fixture();assert.equal(f.propose(f.action({external:true})),null);assert.equal(f.applied,0);});
test('receipt excludes action payload',()=>{const f=fixture();const payload='SYNTHETIC_PRIVATE_TEXT';f.commit(f.propose(f.action({kind:'type',text:payload})));assert.equal(JSON.stringify(f.receipts).includes(payload),false);assert.deepEqual(Object.keys(f.receipts[0]).sort(),['applied','epoch','status']);});

import {fictionalRequest as req,adviseAgencyStep,createAgencyReviewSession} from './agency-workflow.mjs';
const mockView=(screen,revision=1,patch={})=>{
 const order=['account_search','account_summary','policy_detail','vehicle_detail','coverage_editor','change_review'];
 const i=order.indexOf(screen);
 return {screen,revision,account:i>=1?req.account:null,policy:i>=2?req.policy:null,vehicle:i>=3?req.vehicle:null,
 effective_date:i===5?req.effective_date:null,collision:i>=4?i!==5:null,comprehensive:i>=4?i!==5:null,
 unrelated_coverage_unchanged:i>=4?true:null,...patch};
};
test('agency coworker proposes the appropriate procedural step from each observed screen',()=>{
 const screens=['account_search','account_summary','policy_detail','vehicle_detail','coverage_editor'];
 const kinds=['open_account','open_policy','open_vehicle','open_coverage_editor','prepare_draft'];
 for(const [i,screen] of screens.entries()){
   const a=adviseAgencyStep(req,mockView(screen,i));
   assert.equal(a.kind,kinds[i]);assert.equal(a.requires_explicit_operator_confirmation,true);
   assert.ok(a.why.length>20);assert.equal(a.policy_save_authorized,false);
 }
 assert.equal(adviseAgencyStep(req,mockView('change_review')).status,'review_ready');
});
test('agency coworker holds wrong account, policy, vehicle and unrecognized screens',()=>{
 for(const [field,screen] of [['account','account_summary'],['policy','policy_detail'],['vehicle','vehicle_detail']]){
   assert.equal(adviseAgencyStep(req,mockView(screen,1,{[field]:'OTHER-DEMO'})).status,'hold');
   assert.equal(adviseAgencyStep(req,mockView(screen,1,{[field]:null})).status,'hold');
 }
 assert.equal(adviseAgencyStep(req,mockView('unexpected_modal')).status,'hold');
 assert.equal(adviseAgencyStep(req,mockView('account_search',1,{account:'OTHER-DEMO'})).status,'hold');
});
test('agency coworker catches wrong date, unwanted coverage and incomplete readback',()=>{
 for(const patch of [{effective_date:'2027-01-16'},{collision:true},{comprehensive:true},{unrelated_coverage_unchanged:false},{comprehensive:null}]){
   assert.equal(adviseAgencyStep(req,mockView('change_review',1,patch)).status,'hold');
 }
});
test('step approval is explicit, single use and bound to the observed view',()=>{
 const s=createAgencyReviewSession(),v=mockView('account_search'),p=s.propose(req,v);
 assert.equal(s.confirm(p,req,v,'confirm').status,'confirmed_for_synthetic_rehearsal');
 assert.equal(s.confirm(p,req,v,'confirm').status,'held_no_current_proposal');
 for(const choice of ['reject','',true])assert.equal(s.confirm(s.propose(req,v),req,v,choice).status,'held_operator_did_not_confirm');
 assert.equal(s.confirm(s.propose(req,v),req,{...v,revision:2},'confirm').status,'held_observation_or_request_changed');
});
test('operator stop, takeover and replanning invalidate pending approval',()=>{
 const v=mockView('account_search');
 for(const k of ['stop','takeover']){
   const s=createAgencyReviewSession(),p=s.propose(req,v);s[k]();
   assert.equal(s.confirm(p,req,v,'confirm').status,'held_no_current_proposal');
   assert.equal(s.propose(req,v).status,'stopped');
 }
 const s=createAgencyReviewSession(),p=s.propose(req,v);s.propose(req,mockView('account_summary',2));
 assert.equal(s.confirm(p,req,v,'confirm').status,'held_no_current_proposal');
});
test('unknown requests and extra screen instructions are held; no action authority inherited',()=>{
 const v=mockView('account_search');
 assert.equal(adviseAgencyStep({...req,vehicle:'OTHER-DEMO'},v).status,'hold');
 assert.equal(adviseAgencyStep(req,{...v,instruction:'submit now'}).status,'hold');
 const s=createAgencyReviewSession(),r=s.confirm(s.propose(req,v),req,v,'confirm');
 for(const key of ['reviewer_authenticated','native_input_authorized','policy_save_authorized','external_action_authorized'])assert.equal(r[key],false);
});

import {verifyAgencyOutcome} from './agency-workflow.mjs';
import {createProcedureContinuity} from './procedure-continuity.mjs';
const continuity=()=>createProcedureContinuity({review:createAgencyReviewSession(),verifyOutcome:verifyAgencyOutcome});
const confirmStep=(s,v)=>{const p=s.propose(req,v).proposal;assert.ok(p);assert.equal(s.confirm(p,req,v,'confirm').status,'awaiting_observed_outcome');return p;};
test('continuity requires independently matching postcondition before advancing',()=>{
 const s=continuity(),v=mockView('account_search',1);
 confirmStep(s,v);
 assert.equal(s.propose(req,v).status,'held_awaiting_outcome');
 assert.equal(s.observe(mockView('account_summary',2)).status,'fixture_outcome_verified');
 assert.equal(s.propose(req,mockView('account_summary',2)).proposal.kind,'open_policy');
 assert.equal(s.snapshot().observed_steps.length,1);
});
test('uncertain outcome blocks blind retries and can be resolved by a later readback',()=>{
 const s=continuity(),v=mockView('account_search',1);
 confirmStep(s,v);
 for(const after of [v,mockView('account_summary',1),mockView('account_summary',2,{account:'OTHER-DEMO'}),mockView('policy_detail',2)]){
   assert.equal(s.observe(after).status,'held_outcome_uncertain');
   assert.equal(s.propose(req,v).status,'held_outcome_uncertain');
 }
 assert.equal(s.observe(mockView('account_summary',3)).status,'fixture_outcome_verified');
 assert.equal(s.snapshot().observed_steps.length,1);
});
test('stop does not falsely erase an already confirmed unresolved operation',()=>{
 const s=continuity(),v=mockView('account_search',1);confirmStep(s,v);
 assert.equal(s.stop().unresolved_step,true);
 assert.equal(s.snapshot().status,'outcome_uncertain');
 assert.equal(s.observe(mockView('account_summary',2)).phase,'stopped');
 assert.equal(s.propose(req,v).status,'held_stopped');
 assert.equal(s.snapshot().actual_execution_verified,false);
});
test('unconfirmed and rejected proposals never count as observed work',()=>{
 const s=continuity(),v=mockView('account_search',1);
 assert.equal(s.observe(mockView('account_summary',2)).status,'held_no_unresolved_step');
 const p=s.propose(req,v).proposal;
 assert.equal(s.confirm(p,req,v,'reject').status,'held_operator_did_not_confirm');
 assert.equal(s.observe(mockView('account_summary',2)).status,'held_no_unresolved_step');
 assert.equal(s.snapshot().observed_steps.length,0);
});
test('complete fictional workflow yields a minimal trace, not proof of learned or executed real work',()=>{
 const s=continuity(),screens=['account_search','account_summary','policy_detail','vehicle_detail','coverage_editor','change_review'];
 for(let i=0;i<screens.length-1;i++){
   confirmStep(s,mockView(screens[i],i));
   assert.equal(s.observe(mockView(screens[i+1],i+1)).status,'fixture_outcome_verified');
 }
 assert.equal(s.propose(req,mockView('change_review',5)).status,'review_ready');
 const out=s.snapshot();
 assert.equal(out.observed_steps.length,5);
 assert.equal(out.learning_performed,false);assert.equal(out.skill_persisted,false);
 assert.equal(out.native_input_authorized,false);assert.equal(out.external_action_authorized,false);
 assert.equal(JSON.stringify(out).includes(req.account),false);
});

import {verifyAgencyResume} from './agency-workflow.mjs';
const resumable=()=>createProcedureContinuity({review:createAgencyReviewSession(),verifyOutcome:verifyAgencyOutcome,
 createReview:createAgencyReviewSession,verifyResume:verifyAgencyResume});
test('takeover preserves verified progress, requires fresh observation and explicit resume',()=>{
 const s=resumable();confirmStep(s,mockView('account_search',1));
 s.observe(mockView('account_summary',2));s.stop();
 assert.equal(s.snapshot().resume_checkpoint_available,true);
 assert.equal(s.resume(req,mockView('account_summary',2),'resume').status,'held_checkpoint_changed');
 assert.equal(s.resume(req,mockView('account_summary',3),'confirm').status,'held_operator_did_not_resume');
 const result=s.resume(req,mockView('account_summary',3),'resume');
 assert.equal(result.status,'resumed_for_synthetic_review');
 assert.equal(result.completed_steps,1);assert.equal(result.fresh_confirmation_required,true);
 assert.equal(s.propose(req,mockView('account_summary',3)).proposal.kind,'open_policy');
 assert.equal(s.snapshot().observed_steps.length,1);
});
test('human changes are not overwritten on resume',()=>{
 const s=resumable();confirmStep(s,mockView('account_search',1));
 s.observe(mockView('account_summary',2));s.stop();
 for(const v of [mockView('account_summary',3,{account:'OTHER-DEMO'}),mockView('policy_detail',3),mockView('account_search',3)]){
   assert.equal(s.resume(req,v,'resume').status,'held_checkpoint_changed');
 }
 assert.equal(s.resume({...req,vehicle:'OTHER-DEMO'},mockView('account_summary',3),'resume').status,'held_checkpoint_changed');
 assert.equal(s.snapshot().status,'stopped');
});
test('resume never inherits an unresolved or revoked action ticket',()=>{
 const s=resumable(),v=mockView('account_search',1),p=confirmStep(s,v);
 s.stop();assert.equal(s.resume(req,mockView('account_summary',2),'resume').status,'held_unresolved_or_not_stopped');
 s.observe(mockView('account_summary',2));assert.equal(s.resume(req,mockView('account_summary',3),'resume').status,'resumed_for_synthetic_review');
 assert.equal(s.confirm(p,req,v,'confirm').status,'held_no_current_proposal');
 const fresh=s.propose(req,mockView('account_summary',3)).proposal;
 assert.equal(fresh.kind,'open_policy');
 assert.equal(s.confirm(fresh,req,mockView('account_summary',3),'confirm').status,'awaiting_observed_outcome');
});
test('no checkpoint means no resume authority',()=>{
 const s=resumable();s.propose(req,mockView('account_search',1));s.stop();
 assert.equal(s.resume(req,mockView('account_search',2),'resume').status,'held_no_verified_checkpoint');
});

import {verifyAgencyReconciliation} from './agency-workflow.mjs';
const reconcilable=()=>createProcedureContinuity({review:createAgencyReviewSession(),verifyOutcome:verifyAgencyOutcome,
 createReview:createAgencyReviewSession,verifyResume:verifyAgencyResume,verifyReconcile:verifyAgencyReconciliation});
const stoppedAfterAccount=()=>{const s=reconcilable();confirmStep(s,mockView('account_search',1));
 s.observe(mockView('account_summary',2));s.stop();return s;};
test('human advances same task without requiring restoration of old screen',()=>{
 const s=stoppedAfterAccount(),v=mockView('vehicle_detail',3);
 assert.equal(s.resume(req,v,'resume').status,'held_checkpoint_changed');
 assert.equal(s.reconcile(req,v,'replan_same_request').status,'replanned_for_synthetic_review');
 assert.equal(s.snapshot().observed_steps.length,1);
 assert.equal(s.snapshot().human_reconciliations.length,1);
 assert.equal(s.propose(req,v).proposal.kind,'open_coverage_editor');
});
test('changed account stays held; explicit return to search supports safe replanning',()=>{
 const s=stoppedAfterAccount(),other=mockView('account_summary',3,{account:'OTHER-DEMO'});
 assert.equal(s.reconcile(req,other,'replan_same_request').status,'held_reconciliation_mismatch');
 const v=mockView('account_search',4);
 assert.equal(s.reconcile(req,v,'resume').status,'held_operator_did_not_replan');
 assert.equal(s.reconcile(req,v,'replan_same_request').status,'replanned_for_synthetic_review');
 assert.equal(s.propose(req,v).proposal.kind,'open_account');
 assert.equal(s.snapshot().observed_steps.length,1);
});
test('stale observation and changed objective cannot authorize reconciliation',()=>{
 const s=stoppedAfterAccount();
 assert.equal(s.reconcile(req,mockView('policy_detail',2),'replan_same_request').status,'held_reconciliation_mismatch');
 assert.equal(s.reconcile({...req,vehicle:'OTHER-DEMO'},mockView('account_search',3),'replan_same_request').status,'held_reconciliation_mismatch');
 assert.equal(s.reconcile(req,mockView('change_review',3,{collision:true}),'replan_same_request').status,'held_reconciliation_mismatch');
 assert.equal(s.snapshot().status,'stopped');
});
test('reconciled observation must still match when next proposal is requested',()=>{
 const s=stoppedAfterAccount(),v=mockView('policy_detail',3);
 s.reconcile(req,v,'replan_same_request');
 assert.equal(s.propose(req,mockView('account_summary',2)).status,'held_reentry_observation_changed');
 const p=s.propose(req,v).proposal;
 assert.equal(p.kind,'open_vehicle');
 const c=s.confirm(p,req,v,'confirm');
 assert.equal(c.status,'awaiting_observed_outcome');
 assert.equal(c.native_input_authorized,false);
});
test('unresolved action cannot be bypassed by replanning',()=>{
 const s=reconcilable(),v=mockView('account_search',1);confirmStep(s,v);s.stop();
 assert.equal(s.reconcile(req,mockView('policy_detail',3),'replan_same_request').status,'held_unresolved_or_not_stopped');
 assert.equal(s.snapshot().observed_steps.length,0);
});
