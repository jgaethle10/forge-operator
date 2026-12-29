import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {startFabricLocalRuntime} from '../systemia/mcp/fabric-local-runtime.mjs';

test('shared learning route is disabled unless explicitly admitted',async()=>{
 const s=await startFabricLocalRuntime({host:'127.0.0.1',port:0,catalog:[],faieSurfaceEnabled:false,academyLearningRouteEnabled:false});
 try{
  for(const p of ['/learn','/learn/','/learn/copilot/','/learn/library/']){
   assert.equal((await fetch(s.url+p)).status,404,p);
  }
 }finally{await s.close()}
});

test('admitted Academy frontage serves six experiences without exposing held content',async()=>{
 const s=await startFabricLocalRuntime({host:'127.0.0.1',port:0,catalog:[],faieSurfaceEnabled:false,academyLearningRouteEnabled:true});
 try{
  const redirect=await fetch(s.url+'/learn',{redirect:'manual'});
  assert.equal(redirect.status,308);assert.equal(redirect.headers.get('location'),'/learn/');
  const pages=['/learn/','/learn/library/','/learn/copilot/','/learn/explorer/','/learn/workplace/'];
  for(const p of pages){
   const r=await fetch(s.url+p);
   assert.equal(r.status,200,p);
   assert.equal(r.headers.get('x-evercraft-static-program'),'academy-learning-preview-v1');
   assert.match(r.headers.get('content-security-policy'),/connect-src 'none'/);
   assert.match(r.headers.get('content-security-policy'),/frame-ancestors 'none'/);
   assert.equal(r.headers.get('x-robots-tag'),'noindex, nofollow');
   assert.equal(r.headers.get('cache-control'),'no-store');
   const h=await fetch(s.url+p,{method:'HEAD'});
   assert.equal(h.status,200);assert.equal(await h.text(),'');
  }
  const expected=await readFile(new URL('../public/apps/evercraft-academy/lessons/copilot-first-meeting.html',import.meta.url));
  const lesson=await fetch(s.url+'/learn/copilot/');
  assert.deepEqual(Buffer.from(await lesson.arrayBuffer()),expected);
  assert.match(lesson.headers.get('content-security-policy'),/script-src 'sha256-/);
  const home=await (await fetch(s.url+'/learn/')).text();
  for(const p of ['/learn/copilot/','/learn/explorer/','/learn/workplace/','/aiden-lab/','/aiden-lab/classroom/','/learn/library/'])assert.ok(home.includes('href="'+p+'"'),p);
  const lib=await (await fetch(s.url+'/learn/library/')).text();
  for(const p of ['/learn/copilot/','/learn/explorer/','/learn/workplace/','/engineer/','/aiden-lab/','/aiden-lab/classroom/']){
   assert.ok(lib.includes('href="'+p+'"'),p);
   assert.equal((await fetch(s.url+p)).status,200,p);
  }
  assert.equal((lib.match(/Hosted exhibit pending dependency review/g)||[]).length,3);
  assert.doesNotMatch(lib,/href="\.\.\/\.\.\/worlds\//);
  assert.match(await (await fetch(s.url+'/learn/workplace/')).text(),/href="\/learn\/"/);
  for(const p of ['/learn/private.json','/learn/learning-catalog.json','/learn/lessons/copilot-first-meeting.html','/learn/%2fprivate.json','/learn/unknown/']){
   assert.equal((await fetch(s.url+p)).status,404,p);
  }
  assert.equal((await fetch(s.url+'/learn/copilot/',{method:'POST',body:'{}'})).status,405);
 }finally{await s.close()}
});
