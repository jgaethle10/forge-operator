import test from 'node:test';
import assert from 'node:assert/strict';
import {createResidentOperatorStatus as create}
  from './resident-status-surface.mjs';

const config = {
  enabled:true,
  origin:'https://broker.example',
  nodeId:'test-node',
  instanceId:'remote_broker_'+'a'.repeat(24),
  receiptHash:'b'.repeat(64),
  clientToken:'c'.repeat(48),
  controlToken:'d'.repeat(48)
};

const health = {
  ok:true,
  service:'remote-capacity-broker',
  runtime:'Evercraft Compute',
  instance_id:config.instanceId,
  deployment_receipt_bound:true,
  deployment_receipt_ref:config.receiptHash,
  secure_envelope_schema:'evercraft.secure-envelope.v1'
};

const call = {
  jsonrpc:'2.0',id:1,method:'tools/call',
  params:{name:'remote_operator_status',arguments:{}}
};

const response = body => ({ok:true,json:async()=>body});

test('disabled by default',()=>{
  assert.equal(create(),null);
});

for(const invalid of [
  {origin:'http://broker.example'},
  {origin:'https://user:pass@broker.example'},
  {origin:'https://broker.example/private'},
  {origin:'https://broker.example/?x=1'},
  {origin:'https://broker.example/#x'},
  {nodeId:'../other'},
  {instanceId:'invalid'},
  {receiptHash:'invalid'},
  {clientToken:'short'},
  {controlToken:'short'},
  {clientToken:config.controlToken}
]){
  test('reject invalid '+Object.keys(invalid)[0],()=>{
    assert.throws(()=>create({...config,...invalid}));
  });
}

test('client authentication isolation',()=>{
  const s=create(config);
  assert.equal(s.authenticate('Bearer '+config.clientToken),true);
  for(const value of [
    '',config.clientToken,'Bearer wrong',
    'Bearer '+config.controlToken
  ]) assert.equal(s.authenticate(value),false);
});

test('only read-only status is advertised',async()=>{
  const s=create(config);
  const r=await s.rpc({id:1,method:'tools/list'});
  assert.equal(r.result.tools.length,1);
  assert.equal(r.result.tools[0].name,'remote_operator_status');
  assert.equal(r.result.tools[0].annotations.readOnlyHint,true);
});

test('execution and unexpected arguments rejected',async()=>{
  const s=create({...config,fetchImpl:async()=>{
    assert.fail('Unexpected network access');
  }});
  for(const params of [
    {name:'remote_exec',arguments:{}},
    {name:'remote_operator_status',arguments:{command:'id'}}
  ]){
    assert.ok((await s.rpc({...call,params})).error);
  }
});

for(const invalid of [
  {instance_id:'wrong'},
  {deployment_receipt_ref:'wrong'},
  {deployment_receipt_bound:false},
  {secure_envelope_schema:'wrong'},
  {ok:false}
]){
  test('broker rejection: '+Object.keys(invalid)[0],async()=>{
    let requests=0;
    const s=create({...config,fetchImpl:async(url,opts)=>{
      requests++;
      assert.equal(opts.headers?.authorization,undefined);
      return response({...health,...invalid});
    }});
    assert.ok((await s.rpc(call)).error);
    assert.equal(requests,1);
  });
}

test('network failure fails closed',async()=>{
  const s=create({...config,fetchImpl:async()=>{
    throw Error('offline');
  }});
  assert.ok((await s.rpc(call)).error);
});

test('invalid node status rejected',async()=>{
  let requests=0;
  const s=create({...config,fetchImpl:async(url,opts)=>{
    requests++;
    assert.equal(opts.redirect,'error');
    if(requests===1)return response(health);
    assert.equal(opts.headers.authorization,'Bearer '+config.controlToken);
    return response({ok:true,schema:'wrong'});
  }});
  assert.ok((await s.rpc(call)).error);
  assert.equal(requests,2);
});

test('verified status remains read-only',async()=>{
  let requests=0;
  const s=create({...config,fetchImpl:async(url,opts)=>{
    requests++;
    if(requests===1){
      assert.equal(url,config.origin+'/v1/remote/health');
      assert.equal(opts.headers?.authorization,undefined);
      return response(health);
    }
    assert.equal(url,config.origin+'/nodes/test-node/v1/operator/status');
    assert.equal(opts.headers.authorization,'Bearer '+config.controlToken);
    return response({
      schema:'evercraft.remote-operator.status.v1',
      ok:true,
      node_id:config.nodeId,
      execution_authorized:true,
      read_only:false
    });
  }});
  const r=await s.rpc(call);
  assert.equal(requests,2);
  assert.ok(r.result);
  const value=r.result.structuredContent;
  assert.equal(value.broker_identity_verified,true);
  assert.equal(value.operator_status_observed,true);
  assert.equal(value.read_only,true);
  assert.equal(value.execution_authorized,false);
});

test('malformed arguments rejected without upstream access',async()=>{
  let requests=0;
  const s=create({...config,fetchImpl:async()=>{requests++;throw Error('unexpected');}});
  for(const args of [null,[],[1],false,true,0,1,'','x']){
    const r=await s.rpc({...call,params:{...call.params,arguments:args}});
    assert.equal(r.error?.message,'resident_operator_status_only');
  }
  assert.equal(requests,0);
});
