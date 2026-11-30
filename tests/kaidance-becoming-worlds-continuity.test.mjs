import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
 BECOMING_SCHEMA,BECOMING_PROOFS,becomingSourceFingerprint,
 runBecomingWorldsContinuity
} from '../systemia/organism/kaidance-becoming-worlds-continuity.mjs';

const PIN='81f67a1e50d0cf7246b02d1207dc665b9adab865';
const ROOT=path.resolve(fileURLToPath(new URL('../',import.meta.url)));
const files=[
 ...['engine.mjs','world-engine.mjs','walk-engine.mjs','facility-interiors.mjs',
 'campus-walk.mjs','campus-walk.html','worlds.html','worlds-bridge.mjs']
 .map(x=>'public/art-of-becoming/'+x),
 ...BECOMING_PROOFS.map(x=>x.test)
];
function fixture(t){
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'becoming-nextgen-'));
 const root=path.join(base,'staged'),out=path.join(base,'private-continuity');
 fs.mkdirSync(root,{recursive:true});
 for(const file of files){
  const p=path.join(root,file);fs.mkdirSync(path.dirname(p),{recursive:true});
  fs.writeFileSync(p,'// trusted staged fixture: '+file+'\n');
 }
 t.after(()=>fs.rmSync(base,{force:true,recursive:true}));
 return {base,root,out};
}
function safeSpawn(cmd,args){
 if(cmd==='git'&&args[0]==='rev-parse')return {status:0,stdout:PIN+'\n'};
 if(cmd==='git'&&args[0]==='status')return {status:0,stdout:''};
 if(cmd===process.execPath&&args[0]==='--test')return {status:0,stdout:'test proof passed\n'};
 return {status:1,stderr:'refused'};
}
test('one admitted existing-worlds tick checks a pinned source and writes private receipts',t=>{
 const {root,out}=fixture(t);
 const src=fs.readFileSync(path.join(root,files[0]),'utf8');
 const first=runBecomingWorldsContinuity({
  sourceDir:root,expectedCommit:PIN,outDir:out,
  now:'2026-11-30T20:00:00Z',spawn:safeSpawn
 });
 assert.equal(first.duplicate,false);
 assert.equal(first.report.schema,BECOMING_SCHEMA);
 assert.equal(first.report.status,'proof_passed');
 assert.equal(first.report.scheduler,'existing_systemia_worlds_saban_resident_only');
 assert.equal(first.report.proof_executed_this_tick,true);
 assert.match(first.report.proof_receipt_ref,/^sha256:[a-f0-9]{64}$/);
 assert.equal(first.report.actual_code_changes,0);
 assert.equal(first.report.production_deployed,false);
 assert.equal(first.report.active_development_writer,false);
 assert.equal(first.report.automatically_improved_source,false);
 assert.equal(first.queue.execution_authorized,false);
 assert.equal(first.queue.candidates[0].auto_code_write,false);
 assert.equal(first.snapshot.counts.admitted,0);
 assert.equal(first.snapshot.counts.held,0);
 for(const name of ['state.json','latest.json','queue.json','mission-snapshot.json']){
  assert.equal(fs.statSync(path.join(out,name)).mode&0o777,0o600);
 }
 assert.equal(fs.readFileSync(path.join(root,files[0]),'utf8'),src);
 assert.deepEqual(fs.readdirSync(root).sort(),['public','tests']);
});
test('identical timestamp returns duplicate without running any further work',t=>{
 const {root,out}=fixture(t);
 const tick='2026-11-30T20:00:00Z';
 runBecomingWorldsContinuity({sourceDir:root,expectedCommit:PIN,outDir:out,now:tick,spawn:safeSpawn});
 const duplicate=runBecomingWorldsContinuity({sourceDir:root,expectedCommit:PIN,outDir:out,
  now:'2026-11-30T20:00:10Z',spawn:()=>{throw Error('duplicate must not run')}});
 assert.deepEqual(duplicate,{duplicate:true,tick:Math.floor(Date.parse(tick)/300000),executed:false});
});
test('four consecutive five-minute cycles test distinct actual source properties, without pretend commits',t=>{
 const {root,out}=fixture(t);
 const keys=[];
 for(let i=0;i<4;i++){
  const result=runBecomingWorldsContinuity({
   sourceDir:root,expectedCommit:PIN,outDir:out,
   now:new Date(Date.parse('2026-11-30T20:00:00Z')+i*300000),spawn:safeSpawn
  });
  assert.equal(result.report.status,'proof_passed');
  assert.equal(result.report.actual_code_changes,0);
  keys.push(result.report.proof_key);
 }
 assert.deepEqual(keys,BECOMING_PROOFS.map(x=>x.key));
 const last=JSON.parse(fs.readFileSync(path.join(out,'state.json')));
 assert.equal(last.cursor,0);
});
test('missing, dirty, wrong-commit and failed source tests hold without fake code progress',t=>{
 const {base,root,out}=fixture(t);
 const at='2026-11-30T20:00:00Z';
 const denied=[
  {sourceDir:path.join(base,'missing'),reason:'stage_missing_or_unsafe',spawn:safeSpawn},
  {sourceDir:root,reason:'source_pin_not_installed',
   spawn:(cmd,args)=>cmd==='git'&&args[0]==='rev-parse'?{status:0,stdout:'0'.repeat(40)}:safeSpawn(cmd,args)},
  {sourceDir:root,reason:'stage_dirty_or_unreadable',
   spawn:(cmd,args)=>cmd==='git'&&args[0]==='status'?{status:0,stdout:' M public/art-of-becoming/engine.mjs'}:safeSpawn(cmd,args)},
  {sourceDir:root,reason:'source_test_failed',
   spawn:(cmd,args)=>cmd===process.execPath?{status:1,stdout:'failed'}:safeSpawn(cmd,args)}
 ];
 for(let i=0;i<denied.length;i++){
  const x=denied[i],dest=path.join(base,'out-'+i);
  const result=runBecomingWorldsContinuity({sourceDir:x.sourceDir,
   expectedCommit:PIN,outDir:dest,now:at,spawn:x.spawn});
  assert.equal(result.report.status,'held');
  assert.equal(result.report.hold_reason,x.reason);
  assert.equal(result.report.actual_code_changes,0);
  assert.equal(result.queue.execution_authorized,false);
  assert.equal(result.snapshot.counts.held,1);
 }
 assert.equal(fs.existsSync(out),false);
});
test('source update is detected and reviewed, not silently applied',t=>{
 const {root,out}=fixture(t);
 const first=runBecomingWorldsContinuity({sourceDir:root,expectedCommit:PIN,outDir:out,
  now:'2026-11-30T20:00:00Z',spawn:safeSpawn});
 const sha=becomingSourceFingerprint(root);
 fs.writeFileSync(path.join(root,files[0]),'// revised source evidence\n');
 assert.notEqual(becomingSourceFingerprint(root),sha);
 const second=runBecomingWorldsContinuity({sourceDir:root,expectedCommit:PIN,outDir:out,
  now:'2026-11-30T20:05:00Z',spawn:safeSpawn});
 assert.equal(second.snapshot.counts.changed,1);
 assert.equal(second.report.status,'proof_passed');
 assert.notEqual(second.report.source_fingerprint,first.report.source_fingerprint);
});
test('malicious source and output paths fail closed',t=>{
 const {base,root,out}=fixture(t);
 assert.throws(()=>runBecomingWorldsContinuity({sourceDir:root,expectedCommit:'main',outDir:out}),/pin_required/);
 assert.throws(()=>runBecomingWorldsContinuity({sourceDir:root,expectedCommit:PIN,
  outDir:path.join(root,'private')}),/output_inside_source_refused/);
 assert.equal(fs.existsSync(path.join(root,'private')),false);
 const link=path.join(base,'link');
 fs.symlinkSync(root,link);
 const status=runBecomingWorldsContinuity({sourceDir:link,expectedCommit:PIN,
  outDir:path.join(base,'out2'),now:'2026-11-30T20:00:00Z',spawn:safeSpawn});
 assert.equal(status.report.hold_reason,'stage_missing_or_unsafe');
});
test('admission remains a child of existing Systemia Saban Worlds service, never a second scheduler',()=>{
 const runner=fs.readFileSync(path.join(ROOT,'systemia/organism/kaidance-worlds-saban-runner.mjs'),'utf8');
 const supervisor=JSON.parse(fs.readFileSync(path.join(ROOT,'systemia/core/resident-services.json')));
 const service=supervisor.services.filter(s=>s.service_key==='kaidance-worlds-saban-review');
 assert.equal(service.length,1);
 assert.equal(service[0].cadence_seconds,300);
 assert.match(runner,/SYSTEMIA_BECOMING_CONTINUITY_ENABLED/);
 assert.match(runner,/runBecomingWorldsContinuity/);
 assert.doesNotMatch(runner,/(setInterval|node-cron|scheduleJob|spawn\(.*becoming)/);
});

test('the existing Kaidance mission fabric optionally observes Becoming receipts without a new clock',()=>{
 const manifest=JSON.parse(fs.readFileSync(path.join(ROOT,'systemia/collider/mission-sources.json'),'utf8'));
 const sources=manifest.sources.filter(s=>s.source_key==='kaidance-becoming-worlds-continuity');
 assert.equal(sources.length,1);
 assert.equal(sources[0].required,false);
 assert.equal(sources[0].stale_after_seconds,900);
 assert.equal(sources[0].path,'../../artifacts/kaidance-becoming-worlds-continuity/mission-snapshot.json');
 const frontier=fs.readFileSync(path.join(ROOT,'systemia/organism/kaidance-frontier-cycle.mjs'),'utf8');
 assert.match(frontier,/source_key: 'kaidance-becoming-worlds-continuity'/);
 assert.match(frontier,/path: '\.\.\/kaidance-becoming-worlds-continuity\/mission-snapshot\.json'/);
});
