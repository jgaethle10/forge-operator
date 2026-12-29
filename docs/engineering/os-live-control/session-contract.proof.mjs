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
