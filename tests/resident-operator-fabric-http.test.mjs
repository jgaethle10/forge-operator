import test from 'node:test';
import assert from 'node:assert/strict';
import {startFabricLocalRuntime} from '../systemia/mcp/fabric-local-runtime.mjs';

const clientToken='c'.repeat(40),controlToken='d'.repeat(40);
const config={enabled:true,origin:'https://broker.example.invalid',nodeId:'test-node',
  instanceId:'remote_broker_'+'a'.repeat(24),receiptHash:'sha256:'+'b'.repeat(64),clientToken,controlToken};
const rpc=(method,params={})=>({jsonrpc:'2.0',id:1,method,params});
async function post(rt,path,body,token){
  return fetch(rt.url+path,{method:'POST',headers:{'content-type':'application/json',accept:'application/json',
    ...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
}
test('real Fabric HTTP keeps private status endpoint disabled by default',async()=>{
  const rt=await startFabricLocalRuntime({host:'127.0.0.1',port:0,catalog:[],faieSurfaceEnabled:false});
  try{
    assert.equal((await post(rt,'/mcp/evercraft-remote',rpc('tools/list'),clientToken)).status,404);
    assert.equal((await fetch(rt.url+'/health')).status,200);
  }finally{await rt.close();}
});
test('real Fabric HTTP requires client auth and isolates status canary from public catalog',async()=>{
  let upstreamCalls=0;
  const fetchImpl=async(url,opts)=>{
    upstreamCalls++;
    assert.equal(opts.redirect,'error');
    if(url===config.origin+'/v1/remote/health'){
      assert.equal(opts.headers,undefined);
      return {ok:true,json:async()=>({ok:true,service:'remote-capacity-broker',runtime:'Evercraft Compute',
        instance_id:config.instanceId,deployment_receipt_bound:true,deployment_receipt_ref:config.receiptHash,
        secure_envelope_schema:'evercraft.secure-envelope.v1'})};
    }
    assert.equal(url,config.origin+'/nodes/test-node/v1/operator/status');
    assert.equal(opts.headers.authorization,'Bearer '+controlToken);
    return {ok:true,json:async()=>({ok:true,schema:'evercraft.remote-operator.status.v1',private_field:'never-return'})};
  };
  const rt=await startFabricLocalRuntime({host:'127.0.0.1',port:0,catalog:[],faieSurfaceEnabled:false,
    residentOperatorStatusConfig:{...config,fetchImpl}});
  try{
    const route='/mcp/evercraft-remote';
    for(const token of [undefined,'incorrect',controlToken]){
      assert.equal((await post(rt,route,rpc('initialize'),token)).status,401);
      assert.equal((await post(rt,route,rpc('tools/list'),token)).status,401);
    }
    const listing=await (await post(rt,route,rpc('tools/list'),clientToken)).json();
    assert.deepEqual(listing.result.tools.map(x=>x.name),['remote_operator_status']);
    const publicList=await (await post(rt,'/mcp',rpc('tools/list'))).json();
    assert.ok(Array.isArray(publicList.result.tools));
    assert.ok(!publicList.result.tools.some(x=>x.name==='remote_operator_status'));
    for(const name of ['remote_exec','remote_write_file','remote_read_file']){
      const response=await (await post(rt,route,rpc('tools/call',{name,arguments:{}}),clientToken)).json();
      assert.ok(response.error);
    }
    assert.equal(upstreamCalls,0);
    const response=await (await post(rt,route,rpc('tools/call',{name:'remote_operator_status',arguments:{}}),clientToken)).json();
    assert.equal(response.result.structuredContent.operator_status_observed,true);
    assert.equal(response.result.structuredContent.execution_authorized,false);
    assert.ok(!JSON.stringify(response).includes('never-return'));
    assert.equal(upstreamCalls,2);
  }finally{await rt.close();}
});
