import test from 'node:test';
import assert from 'node:assert/strict';
import {issueSkyOpsSession,verifySkyOpsSession} from '../systemia/skyops/auth.mjs';
import {authorizeSkyOpsActor} from '../systemia/skyops/domain.mjs';

const key='skyops-test-secret-at-least-thirty-two-bytes-long';
const at=new Date('2026-11-30T08:00:00Z');
const session=(overrides={})=>issueSkyOpsSession({subject:'staff-user-001',
 tenant_key:'operator-one',role:'manager',facility_keys:['sea-lot'],secret:key,now:at,
 ttl_seconds:3600,...overrides});

test('verified signed session becomes a facility-scoped active actor',()=>{
 const actor=verifySkyOpsSession({token:session(),secret:key,
  now:new Date('2026-11-30T08:30:00Z')});
 assert.equal(actor.active,true);assert.equal(actor.role,'manager');
 assert.equal(authorizeSkyOpsActor({actor,tenant_key:'operator-one',facility_key:'sea-lot',
  allowed_roles:['owner','manager']}).authorized,true);
 assert.equal(authorizeSkyOpsActor({actor,tenant_key:'operator-one',facility_key:'other-lot',
  allowed_roles:['owner','manager']}).authorized,false);
});

test('token tampering and a different signing secret fail closed',()=>{
 const token=session(),parts=token.split('.');
 const changed=`${parts[0]}.${parts[1].slice(0,-1)}A.${parts[2]}`;
 assert.throws(()=>verifySkyOpsSession({token:changed,secret:key,now:at}),/invalid_signature|malformed_token/);
 assert.throws(()=>verifySkyOpsSession({token,secret:'another-secret-that-is-long-enough-for-tests',now:at}),/invalid_signature/);
});

test('expired and future-issued sessions fail closed',()=>{
 const expired=session({ttl_seconds:60});
 assert.throws(()=>verifySkyOpsSession({token:expired,secret:key,
  now:new Date('2026-11-30T08:01:00Z')}),/expired/);
 const future=session({now:new Date('2026-11-30T09:00:00Z')});
 assert.throws(()=>verifySkyOpsSession({token:future,secret:key,now:at}),/issued_in_future/);
});

test('weak keys, excessive lifetime, unknown roles and duplicate facilities are rejected',()=>{
 assert.throws(()=>session({secret:'short'}),/weak_secret/);
 assert.throws(()=>session({ttl_seconds:8*60*60+1}),/invalid_ttl/);
 assert.throws(()=>session({role:'superuser'}),/invalid_claims/);
 assert.throws(()=>session({facility_keys:['sea-lot','sea-lot']}),/invalid_claims/);
});

test('unsigned frontend role data is never a session',()=>{
 assert.throws(()=>verifySkyOpsSession({token:JSON.stringify({role:'owner'}),secret:key,now:at}),/malformed_token/);
});
