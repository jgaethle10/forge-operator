import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {openSkyOpsRateLimitStore} from '../systemia/skyops/rate-limit-store.mjs';
import {createSkyOpsRequestGuard} from '../systemia/skyops/security.mjs';
const run=promisify(execFile);

test('shared limiter survives connection changes and fails closed when unavailable',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'skyops-rate-'));fs.chmodSync(dir,0o700);
 const file=path.join(dir,'limits.sqlite');
 try{
  let one=openSkyOpsRateLimitStore({databasePath:file}),two=openSkyOpsRateLimitStore({databasePath:file});
  const make=store=>createSkyOpsRequestGuard({allowedOrigins:['https://parking.example'],bookingLimit:2,
   clock:()=>10000,rateLimiter:store});
  assert.equal(make(one).rateLimitShared,true);
  assert.equal(make(one).inspect({method:'POST',path:'/x',origin:'https://parking.example',clientAddress:'203.0.113.9',routeClass:'booking'}).status,200);
  assert.equal(make(two).inspect({method:'POST',path:'/x',origin:'https://parking.example',clientAddress:'203.0.113.9',routeClass:'booking'}).status,200);
  one.close();
  assert.equal(make(two).inspect({method:'POST',path:'/x',origin:'https://parking.example',clientAddress:'203.0.113.9',routeClass:'booking'}).status,429);
  const closedGuard=make(two);two.close();
  assert.equal(closedGuard.inspect({method:'POST',path:'/x',origin:'https://parking.example',clientAddress:'203.0.113.8',routeClass:'booking'}).status,503);
  assert.equal(fs.statSync(file).mode&0o777,0o600);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});

test('independent processes share one atomic booking quota',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'skyops-rate-race-'));fs.chmodSync(dir,0o700);
 const file=path.join(dir,'limits.sqlite'),seed=openSkyOpsRateLimitStore({databasePath:file});seed.close();
 try{
  const worker=path.resolve('tests/fixtures/skyops-rate-consumer.mjs');
  const answers=await Promise.all(Array.from({length:12},()=>run(process.execPath,[worker,file])));
  const results=answers.map(item=>JSON.parse(item.stdout));
  assert.equal(results.filter(item=>item.status===200&&item.allowed).length,4);
  assert.equal(results.filter(item=>item.status===429&&!item.allowed).length,8);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
