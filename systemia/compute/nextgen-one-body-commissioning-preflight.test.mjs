import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyCommissioning,resolveCurrentCommissioningInputs} from './nextgen-one-body-commissioning-preflight.mjs';
const active='a'.repeat(40),candidate='b'.repeat(40),main='c'.repeat(40),now='2026-12-20T03:02:00Z',stamp='2026-12-20T03:00:00Z';
const tick=Math.floor(Date.parse(stamp)/300000);
const admission={schema:'evercraft.nextgen.release-admission-observation.v1',status:'release_binding_observed',activation_authorized:false,
 process_active:true,process_stable:true,cwd_matches:true,release_env_matches:true,git_head_matches:true,startup_receipt_present:true,startup_receipt_matches:true};
const watch={schema:'evercraft.local-organism-health-watch.v1',state:'healthy',observed_at:stamp,service_state:'active',
 node_id:'evercraft-node002-nextgen',nodeseed_health:{ok:true},release_current:true,organism_release_ref:active,source_release_ref:active};
const report={schema:'evercraft.kaidance.company-heartbeat.v1',heartbeat_seconds:300,observed_at:stamp,tick};
const state={schema:'evercraft.kaidance.company-heartbeat-state.v1',observed_at:stamp,tick};
const queue={schema:'evercraft.kaidance.company-heartbeat.queue.v1',observed_at:stamp,execution_authorized:false,no_remote_work_dispatched:true};
const source={head:candidate,clean:true,activeAncestor:true,mainAncestor:true};
const input={active,candidate,main,now,admission,watch,timerActive:true,watchBinding:true,source,report,state,queue};
test('consistent local observations are review-only; not deployment or singleton proof',()=>{
 const r=classifyCommissioning(input);
 assert.equal(r.status,'READONLY_PREFLIGHT_PASSED_REVIEW_REQUIRED');
 assert.equal(r.observed_company_tick,tick);
 for(const k of ['activation_authorized','execution_authorized','remote_access_verified','estate_single_clock_verified'])assert.equal(r[k],false);
 assert.equal(r.physical_peer_clock_check_required,true);
});
test('diverged, dirty, or wrong candidate holds',()=>{
 for(const change of [{activeAncestor:false},{mainAncestor:false},{clean:false},{head:active}])
 assert.equal(classifyCommissioning({...input,source:{...source,...change}}).status,'HOLD');
});
test('stale watchdog, wrong host and mismatched source hold',()=>{
 for(const change of [{observed_at:'2026-12-20T02:55:00Z'},{node_id:'penguin'},{source_release_ref:candidate},{state:'degraded'}])
 assert.equal(classifyCommissioning({...input,watch:{...watch,...change}}).status,'HOLD');
});
test('watermark mismatch, future report, or authorization claims hold',()=>{
 for(const change of [{state:{...state,tick:tick-1}},{report:{...report,observed_at:now}},
  {queue:{...queue,execution_authorized:true}},{queue:{...queue,no_remote_work_dispatched:false}},
  {timerActive:false},{watchBinding:false},{admission:{...admission,process_stable:false}}])
 assert.equal(classifyCommissioning({...input,...change}).status,'HOLD');
});
test('recovered watchdog must have fresh matching after evidence',()=>{
 const recovered={schema:watch.schema,state:'recovered',observed_at:stamp,after:watch};
 assert.equal(classifyCommissioning({...input,watch:recovered}).status,'READONLY_PREFLIGHT_PASSED_REVIEW_REQUIRED');
 assert.equal(classifyCommissioning({...input,watch:{...recovered,after:{...watch,release_current:false}}}).status,'HOLD');
});

test('derive exact active pin and existing Core output from systemd binding without scanning',()=>{
 const home='/home/coach',workingDirectory=home+'/.local/share/evercraft/releases/forge-operator/'+active;
 const request={home,workingDirectory,startEpochSeconds:Math.floor(Date.parse(stamp)/1000),candidate,main};
 assert.deepEqual(resolveCurrentCommissioningInputs(request),{active,candidate,main,notBefore:new Date(stamp).toISOString(),
  companyOutDir:home+'/.local/state/evercraft/organism/compute/services/systemia-core/workspace/kaidance-company-heartbeat'});
 for(const change of [{workingDirectory:home+'/scratch/'+active},{workingDirectory:home+'/.local/share/evercraft/releases/forge-operator/../'+active},
  {candidate:active},{startEpochSeconds:NaN},{home:'relative'}])
 assert.throws(()=>resolveCurrentCommissioningInputs({...request,...change}));
});
