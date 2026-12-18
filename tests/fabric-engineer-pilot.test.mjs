import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {startFabricLocalRuntime} from '../systemia/mcp/fabric-local-runtime.mjs';

test('Engineer pilot serves only the exact local-only public page',async()=>{
 const server=await startFabricLocalRuntime({host:'127.0.0.1',port:0,catalog:[],faieSurfaceEnabled:false});
 try{
  const expected=await readFile(new URL('../public/apps/evercraft-academy/start.html',import.meta.url),'utf8');
  for(const route of ['/engineer','/engineer/','/engineer/?preview=1']){
   const r=await fetch(server.url+route);
   assert.equal(r.status,200);
   assert.match(r.headers.get('content-type')||'',/text\/html/);
   assert.equal(r.headers.get('cache-control'),'no-store');
   assert.match(r.headers.get('x-robots-tag')||'',/noindex/);
   assert.match(r.headers.get('content-security-policy')||'',/connect-src 'none'/);
   assert.match(r.headers.get('content-security-policy')||'',/frame-ancestors 'none'/);
   assert.equal(await r.text(),expected);
   const head=await fetch(server.url+route,{method:'HEAD'});
   assert.equal(head.status,200);
   assert.equal(await head.text(),'');
  }
  assert.equal((await fetch(server.url+'/engineer/private.json')).status,404);
  const post=await fetch(server.url+'/engineer/',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
  assert.ok(post.status>=400);
  assert.match(expected,/draft_not_submitted/);
  assert.match(expected,/sandbox=""/);
 }finally{await server.close()}
});
