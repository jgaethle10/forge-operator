import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkpointRefreshDecision} from './owned-revenue-research-cycle.mjs';
const now=new Date('2026-11-29T11:40:00Z'),observed_at='2026-11-29T11:37:10Z';
const cp={schema:'evercraft.kaidance.discovery-checkpoint.v1',last_cycle_at:observed_at,records:[],receipt:{schema:'evercraft.kaidance.discovery-checkpoint-receipt.v1',observed_at,qualified_count:0,send_performed:false,crm_write_performed:false}};
test('explicit version acceptance refreshes fresh legacy checkpoint but normal cadence is unchanged',()=>{
 assert.equal(checkpointRefreshDecision(cp,now).state,'fresh');
 assert.equal(checkpointRefreshDecision(cp,now,{requireCurrentRevision:true}).state,'collector_revision_refresh_due');
 const current={...cp,receipt:{...cp.receipt,collector_revision:'bc768b3e6f581c40b0e30348dad62079f5835bf4'}};
 assert.equal(checkpointRefreshDecision(current,now,{requireCurrentRevision:true}).state,'fresh');
 assert.equal(checkpointRefreshDecision(current,new Date(+now+3600000)).state,'refresh_due');
 assert.equal(checkpointRefreshDecision({...cp,receipt:{...cp.receipt,send_performed:true}},now,{requireCurrentRevision:true}).state,'invalid_checkpoint');
});
