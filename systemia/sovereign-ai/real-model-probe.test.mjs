import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { runProbe } from './real-model-probe.mjs';

const digest='a'.repeat(64), model='fixture:latest';
const confirmation='--confirm-disposable-offline-lab';
async function fixture(t,mode) {
  const calls=[];
  let inventory=0;
  const server=http.createServer(async(req,res)=>{
    calls.push(req.method+' '+req.url);
    res.setHeader('content-type','application/json');
    if(req.url==='/api/tags'){
      inventory++;
      const actual=mode==='wrong-digest'||(mode==='changed-digest'&&inventory===3)?'b'.repeat(64):digest;
      const row={name:model,digest:'sha256:'+actual};
      if(mode==='redirect'){res.writeHead(307,{location:'/trap'});res.end();return;}
      res.end(JSON.stringify({models:mode==='duplicate'?[row,row]:[row]}));return;
    }
    if(req.url==='/api/generate'){
      const chunks=[];for await(const chunk of req)chunks.push(chunk);
      const body=JSON.parse(Buffer.concat(chunks).toString());
      assert.equal(body.model,model);
      res.end(JSON.stringify({model:mode==='wrong-model'?'different:latest':model,response:'fixture response',done:mode!=='partial',done_reason:mode==='partial'?'length':'stop'}));return;
    }
    res.writeHead(404);res.end('{}');
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  return {calls,args:{confirmation,model,digest,origin:'http://127.0.0.1:'+server.address().port}};
}
test('full probe receipt preserves synthetic evidence and one-request budget',async t=>{
  const {calls,args}=await fixture(t,'healthy');
  const r=await runProbe(args);
  assert.equal(r.evidenceClass,'synthetic_fixture');
  assert.equal(r.osEgressDenial,'not_tested');
  assert.equal(r.modelRequests,1);
  assert.equal(r.inventoryRequests,3);
  assert.equal(r.outputSha256,createHash('sha256').update('fixture response').digest('hex'));
  assert.deepEqual(calls,['GET /api/tags','GET /api/tags','POST /api/generate','GET /api/tags']);
});
for(const mode of ['wrong-digest','duplicate','redirect']){
  test(mode+' blocks before generation',async t=>{
    const {calls,args}=await fixture(t,mode);
    await assert.rejects(runProbe(args));
    assert.deepEqual(calls,['GET /api/tags']);
  });
}
for(const mode of ['changed-digest','wrong-model','partial']){
  test(mode+' prevents a successful receipt',async t=>{
    const {calls,args}=await fixture(t,mode);
    await assert.rejects(runProbe(args));
    assert.equal(calls.filter(x=>x==='POST /api/generate').length,1);
  });
}
test('missing confirmation and invalid evidence class reject before requests',async t=>{
  const {calls,args}=await fixture(t,'healthy');
  await assert.rejects(runProbe({...args,confirmation:undefined}),/lab_admission_required/);
  await assert.rejects(runProbe({...args,evidenceClass:'verified_hardware'}),/lab_admission_required/);
  assert.deepEqual(calls,[]);
});
