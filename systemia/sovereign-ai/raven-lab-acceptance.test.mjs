import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { startRavenInferenceGateway } from '../raven/inference-gateway.mjs';

test('isolated Raven HTTP acceptance with synthetic Ollama backend', {timeout:15000}, async t => {
  const token = randomBytes(32).toString('hex');
  let gateway, backend, trap;
  let mode = 'healthy';
  const calls = [];
  let redirected = 0;
  async function listen(handler) {
    const server = http.createServer(handler);
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    return server;
  }
  const origin = server => 'http://127.0.0.1:'+server.address().port;
  const close = server => server && new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
  t.after(async()=>{try {if(gateway) await gateway.close();}finally{await close(backend);await close(trap);}});
  trap=await listen((req,res)=>{redirected++;res.writeHead(200,{'content-type':'application/json'});res.end('{"models":[{"name":"fixture-model"}]}');});
  backend=await listen(async(req,res)=>{
    calls.push({method:req.method,url:req.url});
    if(mode==='redirect'){
      res.writeHead(307,{location:origin(trap)+'/trap'});res.end();return;
    }
    res.setHeader('content-type','application/json');
    if(req.url==='/api/tags' && req.method==='GET'){
      res.end(JSON.stringify({models:mode==='missing'?[]:[{name:'fixture-model'}]}));return;
    }
    if(req.url==='/api/generate' && req.method==='POST'){
      for await(const _chunk of req){}
      res.end(JSON.stringify({model:'fixture-model',response:'synthetic result',done:mode!=='partial',done_reason:mode==='partial'?'length':'stop'}));return;
    }
    res.writeHead(404);res.end('{}');
  });
  gateway=await startRavenInferenceGateway({host:'127.0.0.1',port:0,controlToken:token,provider:'ollama',model:'fixture-model',ollamaOrigin:origin(backend)});
  const inference={schema:'evercraft.raven.inference.request.v1',request_id:'lab-r0',role:'qa',input:'Synthetic acceptance prompt',constraints:{internal_analysis_only:true,no_external_actions:true,no_credential_return:true,local_only:true}};
  const validation={schema:'evercraft.raven.inference-validation.request.v1'};
  async function post(route,body,auth=token){
    const headers={'content-type':'application/json'};
    if(auth) headers.authorization='Bearer '+auth;
    const response=await fetch(gateway.url+route,{method:'POST',headers,body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(3000)});
    return {status:response.status,body:await response.json()};
  }
  await t.test('health declares local provider without inference',async()=>{
    const response=await fetch(gateway.url+'/health',{signal:AbortSignal.timeout(3000)});
    assert.equal(response.status,200);
    const body=await response.json();assert.equal(body.provider,'ollama');assert.equal(body.loopback_only,true);assert.equal(calls.length,0);
  });
  await t.test('absent and wrong credentials never call backend',async()=>{
    assert.equal((await post('/v1/infer',inference,null)).status,401);
    assert.equal((await post('/v1/validate',validation,'wrong')).status,401);
    assert.equal(calls.length,0);
  });
  await t.test('missing consequence constraints never call backend',async()=>{
    assert.equal((await post('/v1/infer',{...inference,constraints:{local_only:true}})).status,409);
    assert.equal(calls.length,0);
  });
  await t.test('metadata validation performs only inventory request',async()=>{
    const r=await post('/v1/validate',validation);assert.equal(r.status,200);
    assert.equal(r.body.inference_performed,false);assert.equal(r.body.prompt_sent,false);
    assert.deepEqual(calls,[{method:'GET',url:'/api/tags'}]);
  });
  await t.test('local inference completes and exposes no control token',async()=>{
    const r=await post('/v1/infer',inference);assert.equal(r.status,200);
    assert.equal(r.body.status,'completed');assert.equal(r.body.text,'synthetic result');
    assert.equal(r.body.provider,'ollama');assert.equal(r.body.external_side_effects_authorized,false);
    assert.match(r.body.provider_receipt,/^sha256:[0-9a-f]{64}$/);
    assert.equal(JSON.stringify(r.body).includes(token),false);
    assert.deepEqual(calls.at(-1),{method:'POST',url:'/api/generate'});
  });
  await t.test('missing model and incomplete output fail closed',async()=>{
    mode='missing';assert.equal((await post('/v1/validate',validation)).status,409);
    mode='partial';assert.equal((await post('/v1/infer',inference)).status,409);
  });
  await t.test('both metadata and inference redirects are rejected',async()=>{
    mode='redirect';assert.equal((await post('/v1/validate',validation)).status,409);
    assert.equal((await post('/v1/infer',inference)).status,409);assert.equal(redirected,0);
  });
});
