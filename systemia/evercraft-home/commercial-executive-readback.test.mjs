import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {readExecutiveCommercialContinuity} from './commercial-executive-readback.mjs';
import {startEvercraftHomeServer} from './server.mjs';
import {EvercraftIdentity} from '../identity/identity.mjs';
import {EvercraftPassport} from '../passport/passport.mjs';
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

test('actual authenticated owner can read committed evidence; other Home reader and revoked session cannot',async()=>{
 const f=fixture();let runtime;
 try{
  const identityStateDir=path.join(f.dir,'identity'),passportStateDir=path.join(f.dir,'passport');
  fs.mkdirSync(identityStateDir,{mode:0o700});fs.mkdirSync(passportStateDir,{mode:0o700});
  const identity=new EvercraftIdentity({stateDir:identityStateDir}),passport=new EvercraftPassport({stateDir:passportStateDir});
  const subject='user:commercial-fixture',password='synthetic commercial test password';
  identity.bootstrapOwner({subjectRef:subject,login:'owner',displayName:'Fixture',password,authorityReceiptRef:'fixture:identity'});
  passport.issueGrant({idempotency_key:'fixture:home-read',subject_ref:subject,issuer_ref:'fixture:authority',product:'evercraft-home',scopes:['home.read'],starts_at:new Date(Date.now()-1000).toISOString(),ends_at:new Date(Date.now()+3600000).toISOString(),authority_state:'verified_identity_authority',authority_receipt_ref:'fixture:authorized'});
  // Refresh the synthetic committed tick against the actual server clock.
  const at=new Date().toISOString(),tick=Math.floor(Date.parse(at)/300000);
  f.write('state.json',{...f.state,tick,observed_at:at});
  f.write('latest.json',{...f.report,tick,observed_at:at,commercial_continuity:{...f.report.commercial_continuity,observed_at:at,historical_observed_at:at,recent_observed_at:at}});
  const options={host:'127.0.0.1',port:0,authMode:'passport',identitySecret:'synthetic-test-secret-longer-than-32-bytes',identityStateDir,passportStateDir,credentialStateDir:'',serviceOrigins:{SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR:f.dir}};
  const login=async()=>{const r=await fetch(runtime.url+'/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({login:'owner',password})});assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0]};
  const read=cookie=>fetch(runtime.url+'/api/executive/commercial-continuity',{headers:{cookie}});
  runtime=await startEvercraftHomeServer({...options,ownerSubjectRef:'user:different-owner'});
  assert.equal((await read(await login())).status,403);
  await runtime.close();runtime=null;
  runtime=await startEvercraftHomeServer({...options,ownerSubjectRef:subject});
  const cookie=await login(),response=await read(cookie);
  assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
  const data=await response.json();assert.equal(data.commercial_continuity.historical_rows,1);assert.equal(data.commercial_continuity.verified_cash_usd,null);
  assert.equal(JSON.stringify(data).includes('private_id'),false);
  identity.revokeSubjectSessions({subjectRef:subject});
  assert.equal((await read(cookie)).status,401);
 }finally{if(runtime)await runtime.close();f.close()}
});
