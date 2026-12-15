import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {readExecutiveCommercialContinuity} from './commercial-executive-readback.mjs';
import {startEvercraftHomeServer} from './server.mjs';
import {projectCommercialContinuity} from '../revenue-desk/commercial-continuity-review.mjs';
const now=Date.parse('2026-12-15T07:43:00Z'),at=new Date(now).toISOString();
function fixture(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'commercial-home-'));
 const tick=Math.floor(now/300000);
 const state={schema:'evercraft.kaidance.company-heartbeat-state.v1',tick,observed_at:at};
 const historical={observed_at:at,full_history_confirmed:false,exact_body_verified:false,send_authority:false,results:[{local_id:1,state:'unique_metadata_match',matches:[{message_id:'private_id',occurred_at:at}]}]};
 const recent={schema:'evercraft.systemia.gmail-owned-metadata-snapshot.v1',source:'authenticated_gmail_readonly_api',observed_at:at,provider_send_performed:false,listing_exhausted:true,full_history_confirmed:false,mailbox_scope:'lookback_hours_30',messages:[{message_id:'private_id',direction:'outbound',occurred_at:at}]};
 const report={schema:'evercraft.kaidance.company-heartbeat.v1',tick,observed_at:at,private_extra:'private@example.test',commercial_continuity:{...projectCommercialContinuity({historical,recent,now:new Date(now)}),private_extra:'private_id'}};
 const write=(name,value)=>fs.writeFileSync(path.join(dir,name),JSON.stringify(value),{mode:0o600});
 write('state.json',state);write('latest.json',report);
 return {dir,state,report,write,read:()=>readExecutiveCommercialContinuity({directory:dir,now}),close:()=>fs.rmSync(dir,{recursive:true,force:true})};
}
test('committed heartbeat returns minimal aggregate without private fields',()=>{
 const f=fixture();try{const r=f.read().commercial_continuity;assert.equal(r.historical_rows,1);assert.equal(r.recent_outbound,1);assert.equal(r.verified_cash_usd,null);assert.equal(r.send_authority,false);assert.equal(JSON.stringify(r).includes('private_id'),false);assert.equal(JSON.stringify(r).includes('private@example.test'),false)}finally{f.close()}
});
test('uncommitted tick, stale report, invalid sums, authority claims and unsafe files held',()=>{
 const f=fixture();try{
  const held=()=>assert.equal(f.read().commercial_continuity.state,'private_heartbeat_evidence_held');
  f.write('state.json',{...f.state,tick:f.state.tick-1});held();f.write('state.json',f.state);
  assert.equal(readExecutiveCommercialContinuity({directory:f.dir,now:now+900001}).commercial_continuity.state,'private_heartbeat_evidence_held');
  f.write('latest.json',{...f.report,commercial_continuity:{...f.report.commercial_continuity,recent_inbound:2}});held();
  f.write('latest.json',{...f.report,commercial_continuity:{...f.report.commercial_continuity,send_authority:true}});held();
  f.write('latest.json',f.report);fs.chmodSync(path.join(f.dir,'latest.json'),0o644);held();
 }finally{f.close()}
});
test('local development mode cannot read private commercial route',async()=>{
 const f=fixture();let runtime;
 try{runtime=await startEvercraftHomeServer({host:'127.0.0.1',port:0,authMode:'local',credentialStateDir:'',serviceOrigins:{SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR:f.dir}});
 const r=await fetch(runtime.url+'/api/executive/commercial-continuity');assert.equal(r.status,403);assert.equal(r.headers.get('cache-control'),'no-store');assert.equal((await r.json()).state,'owner_session_required');
 }finally{if(runtime)await runtime.close();f.close()}
});
test('passport runtime rejects anonymous requests before private read',async()=>{
 const f=fixture();let runtime;
 try{runtime=await startEvercraftHomeServer({host:'127.0.0.1',port:0,authMode:'passport',identitySecret:'synthetic-test-secret-longer-than-32-bytes',identityStateDir:path.join(f.dir,'identity'),passportStateDir:path.join(f.dir,'passport'),credentialStateDir:'',serviceOrigins:{SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR:f.dir}});
 const r=await fetch(runtime.url+'/api/executive/commercial-continuity');assert.equal(r.status,401);assert.equal(r.headers.get('cache-control'),'no-store');
 }finally{if(runtime)await runtime.close();f.close()}
});
