import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EvercraftPassport} from '../systemia/passport/passport.mjs';
import {createCirclesService} from '../systemia/circles/service.mjs';

const AT='2026-12-14T12:00:00.000Z';
const actors=['owner_001','member_002','outsider_003'];
function setup(t){
 const dir=mkdtempSync(join(tmpdir(),'circles-passport-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const passport=new EvercraftPassport({stateDir:dir});
 const sessions=new Map();
 for(const subject of actors){
  passport.issueGrant({grant_id:'grant:'+subject,idempotency_key:'issue:'+subject,subject_ref:subject,
   issuer_ref:'identity:fixture',product:'evercraft-circles',scopes:['circles.*'],
   starts_at:'2026-12-01T00:00:00Z',ends_at:'2026-12-31T00:00:00Z',max_delegation_depth:0,
   authority_state:'verified_identity_authority',authority_receipt_ref:'identity:synthetic',purpose:'synthetic_test'});
  sessions.set(subject,{verified:true,subject_ref:subject,expires_at:'2026-12-15T00:00:00Z'});
 }
 let state=null;const store={transact(fn){const d=fn(structuredClone(state));if(Object.hasOwn(d,'next'))state=structuredClone(d.next);return d.result;}};
 const make=()=>createCirclesService({store,passport,resolveSession:token=>sessions.get(token),now:()=>AT});
 const call=(who,operation,input={})=>make().execute(who,{operation,input});
 const circleId=call(actors[0],'createCircle',{name:'Synthetic',region:'Synthetic'}).circle_id;
 const app=call(actors[1],'applyForSeat',{circleId,profession:'Engineer'});
 call(actors[0],'reviewApplication',{applicationId:app.application_id,decision:'approve'});
 return {passport,sessions,make,call,circleId};
}
test('Passport-scoped session and persistent attribution lifecycle',t=>{
 const {call,circleId}=setup(t);
 const p=call(actors[0],'proposeContribution',{circleId,counterparty:actors[1],kind:'research',summary:'Synthetic test',evidenceRef:'artifact:synthetic'});
 assert.equal(p.state,'proposed');
 assert.throws(()=>call(actors[0],'respondContribution',{contributionId:p.contribution_id,acknowledge:true}),/contribution_not_yours/);
 assert.throws(()=>call(actors[2],'myContributions',{circleId}),/active_membership_required/);
 const r=call(actors[1],'respondContribution',{contributionId:p.contribution_id,acknowledge:true});
 assert.equal(r.state,'acknowledged');assert.equal(r.commercial_agreement,false);assert.equal(r.payment_verified,false);
 const stored=call(actors[0],'myContributions',{circleId})[0];
 assert.equal(stored.evidence_verified,false);assert.equal(stored.state,'acknowledged');
 assert.throws(()=>call(actors[1],'respondContribution',{contributionId:p.contribution_id,acknowledge:false}),/contribution_already_resolved/);
});
test('Spoofed principal, expired session, wrong scope, and revoked grant are denied',t=>{
 const {passport,sessions,make,call,circleId}=setup(t);
 assert.throws(()=>make().execute('missing',{operation:'roster',input:{circleId}}),/verified_session_required/);
 assert.throws(()=>make().execute(actors[1],{actor:actors[0],operation:'roster',input:{circleId}}),/unexpected_request_field/);
 assert.throws(()=>call(actors[1],'roster',{circleId,actor:actors[0]}),/unexpected_field/);
 sessions.set('expired',{verified:true,subject_ref:actors[0],expires_at:AT});
 assert.throws(()=>call('expired','roster',{circleId}),/session_expired/);
 passport.revokeGrant({idempotency_key:'revoke:member',grant_id:'grant:'+actors[1],actor_ref:actors[1],
  authority_state:'subject_self_revocation',authority_receipt_ref:'synthetic:revoke',reason:'synthetic_test',revoked_at:AT});
 assert.throws(()=>call(actors[1],'roster',{circleId}),/identity_authorization_required/);
 assert.equal(call(actors[0],'roster',{circleId}).counts.active,2);
});
test('Attribution disputes and duplicate evidence cannot silently become agreements',t=>{
 const {call,circleId}=setup(t);const input={circleId,counterparty:actors[1],kind:'engineering',summary:'Synthetic artifact',evidenceRef:'artifact:2'};
 const p=call(actors[0],'proposeContribution',input);
 assert.throws(()=>call(actors[0],'proposeContribution',input),/contribution_duplicate/);
 assert.throws(()=>call(actors[0],'proposeContribution',{...input,evidenceRef:'https://example.com'}),/evidence_ref_invalid/);
 const d=call(actors[1],'respondContribution',{contributionId:p.contribution_id,acknowledge:false});
 assert.equal(d.state,'disputed');assert.equal(d.commercial_agreement,false);
});
