import test from 'node:test';
import assert from 'node:assert/strict';
import {createChatGPTStatusMcp} from './chatgpt-status-mcp.mjs';
import {registerRemoteOperatorMcp} from './mcp-gateway.mjs';

const NODE='evercraft-node002-nextgen',scope='remote_operator.remote_operator_status';
const resource='https://mcp.example.test/mcp/evercraft-remote';
const issuer='https://identity.example.test/';
const controlToken='synthetic-server-control-token';
const now=1800000000000;
function setup(overrides={}){
  let calls=0,verified=0;
  const binding={endpoint:'https://broker.example.test/nodes/'+NODE,controlToken,
    expectedIdentity:{node_id:NODE,device_fingerprint:'sha256:'+'a'.repeat(64),
      broker_instance_id:'remote_broker_'+'b'.repeat(24),
      deployment_receipt_ref:'sha256:'+'c'.repeat(64)},
    fetchImpl:async()=>{calls++;throw Error(controlToken)},
    admissionConfig:{issuer,resource,clientId:'test-client',issuerSubject:'test-subject',
      ownerSubjectRef:'user:owner',nodeId:NODE,clock:()=>now,
      verifyAccessToken:async()=>{verified++;throw Error('synthetic denied')},
      resolveOwnerSession:async()=>null,
      identity:{getSubject:()=>null,assertSessionActive:()=>null},
      passport:{authorize:()=>null,getSubjectPassport:()=>null}},
  };
  const mcp=createChatGPTStatusMcp({...binding,...overrides});
  const rpc=(method,params={},authorization='')=>mcp.execute({
    rpc:{jsonrpc:'2.0',id:1,method,params},authorization});
  return {mcp,rpc,counts:()=>({calls,verified})};
}
test('OAuth discovery is exact and advertises only status scope',async()=>{
  const f=setup(),meta=f.mcp.protectedResourceMetadata();
  assert.deepEqual(meta,{resource,authorization_servers:[issuer],
    scopes_supported:[scope],bearer_methods_supported:['header']});
  assert.equal(f.mcp.metadataUrl,
    'https://mcp.example.test/.well-known/oauth-protected-resource/mcp/evercraft-remote');
  const list=(await f.rpc('tools/list')).result.tools;
  assert.equal(list.length,1);assert.equal(list[0].name,'remote_operator_status');
  assert.deepEqual(list[0]._meta.securitySchemes,[{type:'oauth2',scopes:[scope]}]);
  assert.deepEqual(list[0].securitySchemes,list[0]._meta.securitySchemes);
  assert.deepEqual(f.counts(),{calls:0,verified:0});
});
test('anonymous and invalid token receive safe OAuth challenge, without contacting node',async()=>{
  const f=setup();
  for(const auth of ['', 'Bearer synthetic-invalid-token']){
    const result=(await f.rpc('tools/call',{name:'remote_operator_status',arguments:{}},auth)).result;
    assert.equal(result.isError,true);
    assert.match(result._meta['mcp/www_authenticate'][0],/resource_metadata=/);
    assert.ok(!JSON.stringify(result).includes(controlToken));
  }
  assert.equal(f.counts().calls,0);
});
test('server control credential is not a user bearer',async()=>{
  const f=setup();
  const r=await f.rpc('tools/call',{name:'remote_operator_status'},'Bearer '+controlToken);
  assert.equal(r.result.isError,true);assert.deepEqual(f.counts(),{calls:0,verified:0});
});
test('all other tools, caller-selected targets and unknown methods rejected before authentication',async()=>{
  const f=setup();
  for(const name of ['remote_exec','remote_read_file','remote_network_status','remote_write_file','remote_list_files'])
    assert.equal((await f.rpc('tools/call',{name})).error.code,-32602);
  for(const args of [{node_id:'other'},{endpoint:'https://other.example.test/'},null,[]])
    assert.equal((await f.rpc('tools/call',{name:'remote_operator_status',arguments:args})).error.code,-32602);
  assert.equal((await f.rpc('unknown')).error.code,-32601);
  assert.deepEqual(f.counts(),{calls:0,verified:0});
});
test('notifications never dispatch status',async()=>{
  const f=setup();
  assert.equal(await f.mcp.execute({rpc:{jsonrpc:'2.0',method:'tools/call',
    params:{name:'remote_operator_status'}},authorization:'Bearer test'}),null);
  assert.deepEqual(f.counts(),{calls:0,verified:0});
});
test('malformed RPC rejected without contacting broker',async()=>{
  const f=setup();
  for(const rpc of [null,[],{jsonrpc:'1.0',id:1,method:'tools/call'},
    {jsonrpc:'2.0',id:{},method:'tools/call'}])
    assert.equal((await f.mcp.execute({rpc})).error.code,-32600);
  assert.deepEqual(f.counts(),{calls:0,verified:0});
});

function httpFixture(){
  const routes=new Map(),app={};
  for(const method of ['get','post','options'])app[method]=(path,handler)=>{
    const key=method+' '+path;
    assert.ok(!routes.has(key),'duplicate route');
    routes.set(key,handler);
  };
  const request=async(method,path,{body,headers={}}={})=>{
    const res={statusCode:200,headers:{},body:undefined,
      setHeader(k,v){this.headers[k.toLowerCase()]=v;return this},
      status(n){this.statusCode=n;return this},
      type(v){this.headers['content-type']=v;return this},
      json(v){this.body=v;return this},end(){return this}};
    await routes.get(method+' '+path)({body,headers},res);
    return res;
  };
  return {app,routes,request};
}
test('explicit status-only mount reuses existing path and never registers legacy tools',async()=>{
  const f=setup(),h=httpFixture();
  assert.deepEqual(registerRemoteOperatorMcp(h.app,{chatgptStatusMcp:f.mcp}),
    {gateway:null,mode:'oauth-status-only'});
  assert.deepEqual([...h.routes.keys()].sort(),[
    'get /.well-known/oauth-protected-resource/mcp/evercraft-remote',
    'get /api/remote-operator/health','get /mcp/evercraft-remote',
    'post /mcp/evercraft-remote'].sort());
  const metadata=await h.request('get','/.well-known/oauth-protected-resource/mcp/evercraft-remote');
  assert.deepEqual(metadata.body,f.mcp.protectedResourceMetadata());
  assert.equal(metadata.headers['cache-control'],'no-store');
  const health=await h.request('get','/api/remote-operator/health');
  assert.equal(health.body.authenticated_node_status_verified,false);
  assert.equal(health.body.execution_authorized,false);
  const get=await h.request('get','/mcp/evercraft-remote');
  assert.equal(get.statusCode,405);
  const list=await h.request('post','/mcp/evercraft-remote',{body:{jsonrpc:'2.0',id:1,method:'tools/list'}});
  assert.deepEqual(list.body.result.tools.map(t=>t.name),['remote_operator_status']);
  assert.equal(list.headers['access-control-allow-origin'],undefined);
  assert.deepEqual(f.counts(),{calls:0,verified:0});
});
test('status-only HTTP mount denies legacy execution, returns safe challenge and accepts notifications without work',async()=>{
  const f=setup(),h=httpFixture();
  registerRemoteOperatorMcp(h.app,{chatgptStatusMcp:f.mcp});
  const call=name=>({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:{}}});
  const blocked=await h.request('post','/mcp/evercraft-remote',{body:call('remote_exec')});
  assert.equal(blocked.body.error.code,-32602);
  const denied=await h.request('post','/mcp/evercraft-remote',{body:call('remote_operator_status')});
  assert.equal(denied.body.result.isError,true);
  assert.match(denied.body.result._meta['mcp/www_authenticate'][0],/resource_metadata=/);
  assert.equal(denied.headers['cache-control'],'no-store');
  const notice=await h.request('post','/mcp/evercraft-remote',{body:{jsonrpc:'2.0',method:'notifications/initialized'}});
  assert.equal(notice.statusCode,202);
  assert.equal(f.counts().calls,0);
});
test('invalid or conflicting status-only mounts fail before registering any route',()=>{
  const f=setup();
  for(const opts of [{chatgptStatusMcp:null},{chatgptStatusMcp:f.mcp,gateway:{}},
    {chatgptStatusMcp:setup({admissionConfig:{
      issuer,resource:'https://mcp.example.test/mcp/other',clientId:'test-client',
      issuerSubject:'test-subject',ownerSubjectRef:'user:owner',nodeId:NODE,
      verifyAccessToken:async()=>null,resolveOwnerSession:async()=>null,
      identity:{getSubject:()=>null,assertSessionActive:()=>null},
      passport:{authorize:()=>null,getSubjectPassport:()=>null}
    }}).mcp}]){
    const h=httpFixture();
    assert.throws(()=>registerRemoteOperatorMcp(h.app,opts),/remote_operator_(status_mount_invalid|mount_modes_conflict)/);
    assert.equal(h.routes.size,0);
  }
});
