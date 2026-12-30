import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {createStatusIntrospectionBinding} from './chatgpt-status-introspection.mjs';

const issuer='https://issuer.example.test/',resource='https://mcp.example.test/mcp';
const clientId='chatgpt-test',issuerSubject='issuer-subject',ownerSubjectRef='user:owner';
const token='synthetic-access-token',auth='Bearer synthetic-introspection-credential';
const now=1800000000000,scope='remote_operator.remote_operator_status';
const secret='synthetic-session-key-at-least-32-characters';
const digest='sha256:'+createHash('sha256').update(token).digest('hex');
function signed(session_id='session-test',subject_ref=ownerSubjectRef){
  const p=Buffer.from(JSON.stringify({schema:'evercraft.identity.session.v1',
    session_id,subject_ref,display_name:'Test owner',signing_key_id:'primary',
    issued_at:new Date(now-1000).toISOString(),expires_at:new Date(now+60000).toISOString()})).toString('base64url');
  return p+'.'+createHmac('sha256',secret).update(p).digest('base64url');
}
function setup(overrides={}){
  const state={claims:{active:true,token_use:'access',iss:issuer,sub:issuerSubject,
    client_id:clientId,aud:resource,scope,iat:now/1000-1,exp:now/1000+60},
    association:{active:true,token_sha256:digest,issuer,resource,client_id:clientId,
      issuer_subject:issuerSubject,owner_subject_ref:ownerSubjectRef,
      session_id:'session-test',signed_session:signed()},calls:[],lookups:[],status:200,
    type:'application/json',raw:null,clock:now,advance:0,transportError:false};
  const config={issuer,resource,clientId,issuerSubject,ownerSubjectRef,
    introspectionEndpoint:issuer+'introspect',introspectionAuthorization:auth,
    sessionKeyring:{primary:secret},clock:()=>state.clock,
    lookupAssociation:async q=>{state.lookups.push(q);state.clock+=state.advance;return state.association},
    fetchImpl:async(url,opts)=>{state.calls.push({url,opts});
      if(state.transportError)throw Error(auth);
      return new Response(state.raw??JSON.stringify(state.claims),
        {status:state.status,headers:{'content-type':state.type}})},
    ...overrides};
  const binding=createStatusIntrospectionBinding(config);
  const verify=()=>binding.verifyAccessToken(token,{issuer,resource,clientId});
  const resolve=c=>binding.resolveOwnerSession(c,{issuer,issuerSubject,clientId});
  return {state,binding,verify,resolve,config};
}
test('introspects exact token and resolves signed token-bound owner session once',async()=>{
  const f=setup(),claims=await f.verify(),session=await f.resolve(claims);
  assert.equal(session.session_id,'session-test');assert.equal(session.subject_ref,ownerSubjectRef);
  assert.equal(f.state.calls.length,1);const {url,opts}=f.state.calls[0];
  assert.equal(url,issuer+'introspect');assert.equal(opts.method,'POST');
  assert.equal(opts.redirect,'error');assert.equal(opts.cache,'no-store');
  assert.equal(opts.headers.authorization,auth);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(opts.body)),
    {token,token_type_hint:'access_token'});
  assert.equal(f.state.lookups[0].token_sha256,digest);
  assert.ok(!JSON.stringify(f.state.lookups).includes(token));
  assert.ok(!JSON.stringify(claims).includes(auth));
  await assert.rejects(f.resolve(claims),/remote_operator_status_denied/);
  const next=await f.verify();await f.resolve(next);assert.equal(f.state.calls.length,2);
});
test('copied claims cannot resolve a trusted session',async()=>{
  const f=setup(),c=await f.verify();
  await assert.rejects(f.resolve({...c}),/remote_operator_status_denied/);
  assert.equal((await f.resolve(c)).session_id,'session-test');
});
const badClaims=[
 ['inactive',c=>c.active=false],['refresh token',c=>c.token_use='refresh'],
 ['missing access classification',c=>delete c.token_use],
 ['wrong issuer',c=>c.iss='https://other.example.test/'],
 ['wrong client',c=>c.client_id='other'],['wrong subject',c=>c.sub='other'],
 ['wrong audience',c=>c.aud='other'],['extra audience',c=>c.aud=[resource,'other']],
 ['broad scope',c=>c.scope+=' remote_exec'],['expired',c=>c.exp=now/1000],
 ['future issued',c=>c.iat=now/1000+1],['not yet valid',c=>c.nbf=now/1000+1],
];
for(const [name,change] of badClaims)test(name+' never accesses local session state',async()=>{
  const f=setup();change(f.state.claims);
  await assert.rejects(f.verify(),/remote_operator_status_denied/);
  assert.equal(f.state.lookups.length,0);
});
const badAssociations=[
 ['inactive association',a=>a.active=false],['wrong token digest',a=>a.token_sha256='sha256:other'],
 ['wrong resource association',a=>a.resource='other'],['wrong mapped owner',a=>a.owner_subject_ref='other'],
 ['wrong session',a=>a.session_id='other'],['substituted signed session',a=>a.signed_session=signed('other')],
 ['invalid signature',a=>a.signed_session+='x'],['wrong signed owner',a=>a.signed_session=signed('session-test','user:other')],
];
for(const [name,change] of badAssociations)test(name+' rejected',async()=>{
  const f=setup();change(f.state.association);await assert.rejects(f.verify(),/remote_operator_status_denied/);
});
test('expired during lookup is rejected',async()=>{
  const f=setup();f.state.advance=61000;await assert.rejects(f.verify(),/remote_operator_status_denied/);
});
test('transport failures, redirects, invalid content and oversized body fail closed',async()=>{
  for(const change of [s=>s.transportError=true,s=>s.status=302,s=>s.status=401,
    s=>s.type='text/html',s=>s.raw='{',s=>s.raw='x'.repeat(32769)]){
    const f=setup();change(f.state);await assert.rejects(f.verify(),/remote_operator_status_denied/);
    assert.equal(f.state.lookups.length,0);
  }
});
test('reject unapproved issuer endpoint origin and caller-supplied introspection bearer',async()=>{
  assert.throws(()=>setup({introspectionEndpoint:'https://other.example.test/introspect'}),
    /status_introspection_config_invalid/);
  const f=setup();
  await assert.rejects(f.binding.verifyAccessToken(auth.slice(7),{issuer,resource,clientId}),
    /remote_operator_status_denied/);
  assert.equal(f.state.calls.length,0);
});
