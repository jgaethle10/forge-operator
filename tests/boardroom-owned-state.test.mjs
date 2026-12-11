import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {fileURLToPath} from 'node:url';
import {emptyBoard,parseArchive,importHistory,applyCommand} from '../systemia/boardroom/owned-state.mjs';
const head={schema:'evercraft.boardroom-data-capture.v1',counts:{BoardSeat:1},held:[]};
const row={entity:'BoardSeat',record:{id:'old-seat',name:'Historical CFO',role_key:'cfo'}};
const archive=[head,row].map(x=>JSON.stringify(x)).join('\n');
const create={id:'cmd1',sessionId:'session1',action:'create',title:'Fixture',question:'What is the next test?',seats:[{id:'finance',name:'Finance',role:'CFO'},{id:'risk',name:'Risk',role:'Contrarian'}]};
test('archive parity, replay and conflict rejection',()=>{
 const parsed=parseArchive('\uFEFF'+archive.replaceAll('\n','\r\n'));
 const initial=importHistory(emptyBoard(),parsed);assert.equal(initial.added,1);
 assert.deepEqual(initial.state.history['BoardSeat:old-seat'],row);
 assert.equal(importHistory(initial.state,parsed).added,0);
 assert.throws(()=>importHistory(initial.state,[{...row,record:{...row.record,name:'Changed'}}]),/conflict/);
 assert.throws(()=>parseArchive(archive+'\n'+JSON.stringify(row)),/Duplicate/);
 assert.throws(()=>parseArchive(JSON.stringify(head)),/count mismatch/);
});
test('manual evidence, dissent, pending approval, idempotence and no execution',()=>{
 let s=applyCommand(emptyBoard(),create);assert.equal(applyCommand(s,create),s);
 assert.throws(()=>applyCommand(s,{...create,title:'Different'}),/Idempotency conflict/);
 assert.throws(()=>applyCommand(s,{id:'decision',sessionId:'session1',action:'decision'}),/Evidence required/);
 for(const [id,seatId,phase] of [['m1','finance','independent'],['m2','risk','dissent']])s=applyCommand(s,{id,sessionId:'session1',action:'record',seatId,phase,text:'Fixture only'});
 s=applyCommand(s,{id:'d1',sessionId:'session1',action:'decision',recommendation:'Test the alternatives',dissent:'Uncertainty remains',nextTest:'A reversible test'});
 assert.equal(s.sessions.session1.decision.status,'pending_approval');
 assert.deepEqual(s.sessions.session1.decision.evidenceIds,['m1','m2']);
 assert.equal(s.sessions.session1.messages[0].provenance,'manual_unverified');
 s=applyCommand(s,{id:'t1',sessionId:'session1',action:'task',title:'Review results'});
 assert.equal(s.sessions.session1.tasks[0].status,'proposed_requires_approval');
 assert.throws(()=>applyCommand(s,{id:'x',sessionId:'session1',action:'execute'}),/Unsupported/);
});
test('local process import, HTTP auth, same-origin writes and persistence',{timeout:20000},async()=>{
 const dir=mkdtempSync(join(tmpdir(),'boardroom-owned-'));const archivePath=join(dir,'source.txt');
 const script=fileURLToPath(new URL('../systemia/boardroom/owned-chamber.mjs',import.meta.url));
 const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port;await new Promise(r=>probe.close(r));
 const token='fixture-access-token-not-a-real-secret-123456';
 const env={...process.env,BOARDROOM_OWNED_STATE_DIR:dir,BOARDROOM_OWNED_ACCESS_TOKEN:token,BOARDROOM_OWNED_PORT:String(port)};
 let child;
 try{
  writeFileSync(archivePath,archive);
  const imported=spawnSync(process.execPath,[script,'import',archivePath],{env,encoding:'utf8'});assert.equal(imported.status,0,imported.stderr);
  const replay=spawnSync(process.execPath,[script,'import',archivePath],{env,encoding:'utf8'});assert.equal(replay.status,0,replay.stderr);assert.equal(JSON.parse(replay.stdout).imported,0);
  const agentPath=join(dir,'agent.txt');
  writeFileSync(agentPath,[{schema:'evercraft.superagent-live-source-capture.v1'},{agent:'Fixture',app_id:'fixture-agent',path:'IDENTITY.md',content:'PRIVATE_FIXTURE_DO_NOT_EXPOSE'}].map(x=>JSON.stringify(x)).join('\n'),{mode:0o600});
  const indexed=spawnSync(process.execPath,[script,'index-agents',agentPath],{env,encoding:'utf8'});assert.equal(indexed.status,0,indexed.stderr);assert.equal(JSON.parse(indexed.stdout).distinctRecords,1);
  const indexedAgain=spawnSync(process.execPath,[script,'index-agents',agentPath],{env,encoding:'utf8'});assert.equal(indexedAgain.status,0,indexedAgain.stderr);
  const emptyPath=join(dir,'empty.txt');writeFileSync(emptyPath,JSON.stringify({schema:'evercraft.superagent-live-source-capture.v1'}),{mode:0o600});
  assert.notEqual(spawnSync(process.execPath,[script,'index-agents',emptyPath],{env,encoding:'utf8'}).status,0);
  child=spawn(process.execPath,[script,'serve'],{env,stdio:['ignore','pipe','pipe']});
  await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('Server exited')})]);
  const url='http://127.0.0.1:'+port,headers={authorization:'Bearer '+token};
  assert.equal((await fetch(url+'/api/state')).status,401);
  assert.equal((await fetch(url+'/api/state',{headers:{...headers,origin:'https://example.invalid'}})).status,403);
  assert.match(await (await fetch(url)).text(),/AI Boardroom/);
  assert.equal((await (await fetch(url+'/api/state',{headers})).json()).history['BoardSeat:old-seat'].record.name,'Historical CFO');
  const dossierState=await (await fetch(url+'/api/state',{headers})).json();assert.equal(dossierState.agentRecoveryIndex.agents[0].name,'Fixture');assert.equal(dossierState.agentRecoveryIndex.executionAuthority,false);assert.doesNotMatch(JSON.stringify(dossierState),/PRIVATE_FIXTURE_DO_NOT_EXPOSE/);
  const post=await fetch(url+'/api/command',{method:'POST',headers:{...headers,origin:url,'content-type':'application/json'},body:JSON.stringify(create)});
  assert.equal(post.status,200);assert.equal((await post.json()).session.id,'session1');
  const review=await fetch(url+'/api/readiness',{method:'POST',headers:{...headers,origin:url,'content-type':'application/json'},body:JSON.stringify({report:{}})});assert.equal(review.status,200);const verdict=await review.json();assert.equal(verdict.status,'needs_review');assert.equal(verdict.approvalAuthority,false);
  assert.equal((await fetch(url+'/api/readiness',{method:'POST',headers:{origin:url,'content-type':'application/json'},body:'{}'})).status,401);
  const denied=await fetch(url+'/api/command',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify(create)});assert.equal(denied.status,403);
  assert.equal(JSON.parse(readFileSync(join(dir,'boardroom.json'),'utf8')).sessions.session1.title,'Fixture');
 }finally{if(child&&child.exitCode===null){child.kill('SIGTERM');await once(child,'exit')}rmSync(dir,{recursive:true,force:true})}
});

test('historical dossier links original records without inventing absent references',async()=>{
 const {buildHistoricalIndex}=await import('../systemia/boardroom/historical-index.mjs');
 const rows=[['BoardSession',{id:'s'}],['BoardMessage',{id:'m',session_id:'s'}],['BoardTask',{id:'t',session_id:'missing'}],['DailyBriefing',{id:'b',session_id:null}],['Discussion',{id:'d'}],['ModelResponse',{id:'r',discussion_id:'d'}]];
 const history=Object.fromEntries(rows.map(([entity,record])=>[entity+':'+record.id,{entity,record}]));
 const idx=buildHistoricalIndex(history);
 assert.deepEqual(idx.sessions[0].messages,['m']);assert.deepEqual(idx.discussions[0].responses,['r']);
 assert.equal(idx.unlinked[0].reason,'target_not_recovered');assert.equal(idx.missingOptional[0].reason,'reference_absent');
 assert.equal(idx.authority,'historical_read_only');
});
