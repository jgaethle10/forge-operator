import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {EvercraftIdentity} from '../systemia/identity/identity.mjs';
import {EvercraftPassport} from '../systemia/passport/passport.mjs';
import {createCirclesHostService} from '../systemia/circles/host-service.mjs';
import {createCirclesMemberHandler} from '../systemia/circles/member-http.mjs';
const AT='2026-12-14T12:00:00.000Z',ORIGIN='https://circles.example.test';
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'circles-host-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const membershipDir=join(dir,'membership'),identityStateDir=join(dir,'identity'),passportStateDir=join(dir,'passport');
 mkdirSync(membershipDir,{mode:0o700});
 const membershipKey=randomBytes(32),secret=randomBytes(32).toString('hex');
 const identity=new EvercraftIdentity({stateDir:identityStateDir});
 const passport=new EvercraftPassport({stateDir:passportStateDir});
 function issue(subject,product='evercraft-circles'){
  passport.issueGrant({grant_id:'grant:'+subject,idempotency_key:'issue:'+subject,subject_ref:subject,issuer_ref:'identity:fixture',
   product,scopes:['circles.*'],starts_at:'2026-12-01T00:00:00Z',ends_at:'2026-12-31T00:00:00Z',max_delegation_depth:0,
   authority_state:'verified_identity_authority',authority_receipt_ref:'fixture:synthetic'});
  return identity.issueSession({schema:'evercraft.identity.authentication.v1',subject_ref:subject,display_name:'Synthetic member',auth_strength:'password'},
   {signingSecret:secret,now:new Date(AT)});
 }
 const owner=issue('owner_001'),member=issue('member_002'),other=issue('other_003','other-product');
 const make=()=>createCirclesHostService({membershipDir,membershipKey,identityStateDir,passportStateDir,sessionKeyring:{primary:secret},now:()=>AT});
 return {make,owner,member,other,identity,passport};
}
test('Real signed sessions, scoped Passport grants and durable private membership compose',t=>{
 const {make,owner,member,other,identity}=fixture(t),service=make();
 const call=(s,operation,input={})=>make().execute(s.token,{operation,input});
 const circleId=call(owner,'createCircle',{name:'Synthetic circle',region:'Synthetic region'}).circle_id;
 assert.equal(call(owner,'myCircles')[0].circle_id,circleId);
 assert.deepEqual(call(member,'myCircles'),[]);
 const app=call(member,'applyForSeat',{circleId,profession:'Engineer'});
 call(owner,'reviewApplication',{applicationId:app.application_id,decision:'approve'});
 assert.equal(call(member,'myCircles')[0].role,'member');
 assert.throws(()=>call(other,'myCircles'),/identity_authorization_required/);
 const broken=owner.token.slice(0,-2)+(owner.token.endsWith('AA')?'BB':'AA');
 assert.throws(()=>service.execute(broken,{operation:'myCircles',input:{}}),/session_signature_invalid/);
 identity.revokeSession({sessionId:member.session.session_id,subjectRef:member.session.subject_ref,at:AT});
 assert.throws(()=>call(member,'myCircles'),/session_revoked/);
 assert.equal(call(owner,'roster',{circleId}).counts.active,2);
});
test('Private HTTP boundary rejects cross-origin, forged and missing credentials',async t=>{
 const {make,owner}=fixture(t);const handler=createCirclesMemberHandler({service:make(),origin:ORIGIN});
 const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const url='http://127.0.0.1:'+server.address().port+'/api/circles/member';
 const req=(body,headers={},method='POST')=>fetch(url,{method,headers:{origin:ORIGIN,'content-type':'application/json',authorization:'Bearer '+owner.token,...headers},...(method==='POST'?{body:JSON.stringify(body)}:{})});
 const command={operation:'myCircles',input:{}};
 assert.equal((await req(command,{origin:'https://unrelated.example.test'})).status,403);
 assert.equal((await req(command,{authorization:''})).status,401);
 assert.equal((await req(command,{authorization:'Bearer forged.signature'})).status,403);
 assert.equal((await req(command,{},'GET')).status,405);
 assert.equal((await req({operation:'myCircles',input:{x:'a'.repeat(9000)}})).status,413);
 const response=await req(command);assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
 assert.deepEqual(await response.json(),{ok:true,result:[]});
 const denied=await req({operation:'myCircles',actor:'member_002'});assert.equal(denied.status,400);
});
