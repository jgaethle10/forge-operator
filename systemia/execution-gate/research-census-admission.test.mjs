import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {EvercraftPassport} from '../passport/passport.mjs';
import {EvercraftMeter} from '../meter/meter.mjs';
import {EvercraftExecutionGate} from './gate.mjs';
import {CENSUS,createResearchCensusAdmission} from './research-census-admission.mjs';
const actor='user:census-fixture';
const request={schema:'evercraft.research-census.request.v1',request_id:'a'.repeat(32)};
const pins={sourceSha:'b'.repeat(40),rootManifestHash:'sha256:'+'c'.repeat(64)};
function fixture(t,{scope=CENSUS.scope,capacity=1,registered=true}={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'census-admission-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const passportStateDir=path.join(root,'passport'),meterStateDir=path.join(root,'meter'),stateDir=path.join(root,'gate');
 const routeLedgerPath=path.join(root,'routes.json');
 fs.writeFileSync(routeLedgerPath,JSON.stringify({schema:'evercraft.direct-door-readiness.v2',universal_fallback:{remote_mcp:'https://example.invalid/mcp'},products:[{slug:CENSUS.dispatcher,name:'fixture',state:'fixture_internal',direct_callable:false,preferred_route:registered?{mode:'registered_internal',registered_dispatcher:CENSUS.dispatcher}:{remote_mcp:'https://example.invalid/mcp'}}]}));
 const passport=new EvercraftPassport({stateDir:passportStateDir}),meter=new EvercraftMeter({stateDir:meterStateDir});
 const starts_at=new Date(Date.now()-60000).toISOString(),ends_at=new Date(Date.now()+3600000).toISOString();
 passport.issueGrant({grant_id:'grant_census',idempotency_key:'grant:census',subject_ref:actor,issuer_ref:'fixture:identity',product:CENSUS.product,scopes:[scope],resource_refs:[CENSUS.resource],starts_at,ends_at,authority_state:'verified_identity_authority',authority_receipt_ref:'fixture:grant'});
 if(capacity)meter.registerEntitlement({entitlement_id:'ent_census',idempotency_key:'ent:census',subject_ref:actor,product:CENSUS.product,metric:CENSUS.metric,limit:capacity,starts_at,ends_at,authority_state:'authoritative_verified',authority_receipt_ref:'fixture:owned-capacity'});
 const gate=new EvercraftExecutionGate({stateDir,passportStateDir,meterStateDir,routeLedgerPath});
 const resolvePrincipal=async session=>session==='verified-fixture'?{subject_ref:actor,expires_at:ends_at}:null;
 const admit=createResearchCensusAdmission({gate,resolvePrincipal,...pins});
 return {gate,meter,admit,resolvePrincipal};
}
test('fixed Census request prepares real Passport permit and Meter reservation, never dispatch',async t=>{
 const f=fixture(t),r=await f.admit(request,'verified-fixture');
 assert.equal(r.status,'prepared');assert.equal(r.dispatch_allowed,false);assert.equal(r.execution_performed,false);
 const lease=f.gate.getLease(r.lease_id);assert.equal(lease.state,'prepared');assert.equal(lease.scope,CENSUS.scope);
 assert.equal(lease.request_fingerprint,r.request_fingerprint);assert.equal(lease.raw_request_stored,false);
 const meter=f.meter.getEntitlementState('ent_census');assert.equal(meter.reserved,1);assert.equal(meter.used,0);
 const retry=await f.admit(request,'verified-fixture');assert.equal(retry.status,'already_recorded');assert.equal(retry.lease_id,r.lease_id);
 assert.equal(f.meter.getEntitlementState('ent_census').reserved,1);
});
test('anonymous and arbitrary caller shell/path/root/source/actor fields never prepare',async t=>{
 const f=fixture(t);
 assert.equal((await f.admit(request,null)).reason,'authentication_required');
 for(const extra of [{shell:'ls'},{path:'/tmp'},{root_ids:['other']},{source_sha:'x'},{actor_ref:actor},{authorized:true}]){
  assert.equal((await f.admit({...request,...extra},'verified-fixture')).reason,'invalid_request');
 }
 assert.equal(f.meter.getEntitlementState('ent_census').reserved,0);
});
test('missing Passport scope and missing capacity fail closed',async t=>{
 const a=fixture(t,{scope:'research.other'});
 assert.equal((await a.admit(request,'verified-fixture')).reason,'scope_denied');
 const b=fixture(t,{capacity:0});
 assert.equal((await b.admit(request,'verified-fixture')).status,'held');
});
test('unregistered internal route cannot fall back to public MCP',async t=>{
 const f=fixture(t,{registered:false});
 assert.equal((await f.admit(request,'verified-fixture')).status,'held');
 assert.equal(f.meter.getEntitlementState('ent_census').reserved,0);
});
test('same request identity with changed trusted source pin cannot reuse reservation',async t=>{
 const f=fixture(t);assert.equal((await f.admit(request,'verified-fixture')).status,'prepared');
 const changed=createResearchCensusAdmission({gate:f.gate,resolvePrincipal:f.resolvePrincipal,...pins,sourceSha:'d'.repeat(40)});
 assert.equal((await changed(request,'verified-fixture')).reason,'request_identity_conflict');
 assert.equal(f.meter.getEntitlementState('ent_census').reserved,1);
});
test('concurrent retry reserves once, a different request cannot exceed the quota',async t=>{
 const f=fixture(t);
 const results=await Promise.all([f.admit(request,'verified-fixture'),f.admit(request,'verified-fixture')]);
 assert.equal(results.filter(r=>r.status==='prepared').length,1);assert.equal(results.filter(r=>r.status==='already_recorded').length,1);
 assert.equal((await f.admit({...request,request_id:'e'.repeat(32)},'verified-fixture')).status,'held');
 assert.equal(f.meter.getEntitlementState('ent_census').reserved,1);
});
