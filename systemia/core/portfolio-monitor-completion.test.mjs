import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {EventEmitter} from 'node:events';
import {completionLine,observeMonitorCompletion,COMPLETION_ENV} from './portfolio-monitor-completion.mjs';
import {SystemiaCoreResidentSupervisor,residentChildEnv} from './resident-supervisor.mjs';
const nonce='a'.repeat(32);
const input={nonce,mode:'live',enforceHealth:true,cycleKey:'fixture',scanned:20,activeFindings:5,blockingFindings:3};
test('completed degraded is distinct from crash; zero findings grants no authority',()=>{
 const line=completionLine(input);
 const r=observeMonitorCompletion({nonce,stdout:'prior output\n'+line+'\n',code:1});
 assert.equal(r.execution_state,'completed');assert.equal(r.portfolio_state,'degraded');assert.equal(r.blocking_findings,3);
 const green=observeMonitorCompletion({nonce,stdout:completionLine({...input,blockingFindings:0}),code:0});
 assert.equal(green.portfolio_state,'no_blocking_findings');assert.equal('deployment_authorized' in green,false);
});
test('reject wrong nonce, exit, signal, error, incomplete output, offline and unenforced result',()=>{
 const line=completionLine(input);
 for(const patch of [{nonce:'b'.repeat(32)},{code:0},{code:2},{signal:'SIGTERM'},{childError:true},
  {stdout:line.slice(0,-5)},{stdout:line+'\nunrelated final output'},{stdout:''}])
  assert.equal(observeMonitorCompletion({nonce,stdout:line,code:1,...patch}).execution_state,'unverified');
 for(const patch of [{mode:'offline'},{enforceHealth:false},{scanned:0},{blockingFindings:6}])
  assert.equal(completionLine({...input,...patch}),null);
 assert.equal(residentChildEnv({[COMPLETION_ENV]:nonce},'other')[COMPLETION_ENV],undefined);
});
test('existing supervisor binds one invocation and retains legacy failed gate and receipt',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'monitor-completion-'));
 const dir=path.join(root,'systemia/organism');fs.mkdirSync(dir,{recursive:true});
 fs.writeFileSync(path.join(dir,'portfolio-sentinel-runner.mjs'),'// fixture');
 fs.writeFileSync(path.join(root,'manifest.json'),JSON.stringify({schema:'evercraft.systemia.workflow-manifest.v1',workflow_key:'portfolio-sentinel'}));
 const configPath=path.join(root,'registry.json');
 fs.writeFileSync(configPath,JSON.stringify({schema:'evercraft.systemia.resident-supervisor-config.v1',services:[
  {service_key:'portfolio-sentinel',mode:'cycle',manifest:'manifest.json',executable:'systemia/organism/portfolio-sentinel-runner.mjs',cadence_seconds:300}]}));
 const stateDir=path.join(root,'state');let bound;
 const supervisor=new SystemiaCoreResidentSupervisor({repoRoot:root,configPath,stateDir,env:{[COMPLETION_ENV]:nonce},
  spawnImpl:(_cmd,_args,options)=>{
   bound=options.env[COMPLETION_ENV];
   const child=new EventEmitter();child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.kill=()=>true;
   queueMicrotask(()=>{child.stdout.emit('data',completionLine({...input,nonce:bound})+'\n');child.emit('close',1,null);});
   return child;
  }});
 try {
  supervisor.start();assert.notEqual(bound,nonce);
  await new Promise(resolve=>setImmediate(resolve));
  const h=supervisor.health();
  assert.equal(h.failed_count,1);assert.equal(h.services[0].status,'failed');
  assert.equal(h.services[0].portfolio_monitor.execution_state,'completed');
  assert.equal(h.services[0].portfolio_monitor.blocking_findings,3);
  const receipt=fs.readFileSync(path.join(stateDir,'receipts.jsonl'),'utf8').trim().split('\n').map(JSON.parse).find(x=>x.type==='cycle.completed');
  assert.equal(receipt.portfolio_monitor.portfolio_state,'degraded');assert.equal(receipt.exit_code,1);
 } finally {await supervisor.stop();fs.rmSync(root,{recursive:true,force:true});}
});
