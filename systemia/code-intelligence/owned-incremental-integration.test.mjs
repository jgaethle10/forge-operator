import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {planOwnedImpact} from './owned-impact.mjs';

const repo=path.resolve(fileURLToPath(new URL('../../',import.meta.url)));
const scanner=path.join(repo,'tools/systemia_architecture_incremental.py');
const PIN='19e22bf941df9ed4dec9527409bb391f2e975d76';
const SOURCE='systemia/organism/kaidance-company-heartbeat.mjs';
const RUNNER='systemia/organism/kaidance-company-heartbeat-runner.mjs';
const TEST='tests/kaidance-company-heartbeat.test.mjs';
const FILES=[
 SOURCE,RUNNER,'systemia/organism/kaidance-next-action.mjs',
 TEST,'tests/kaidance-next-action.test.mjs'
];

function sha(data){return createHash('sha256').update(data).digest('hex')}
function invoke(args){
 const run=spawnSync('python3',[scanner,...args],{encoding:'utf8',timeout:30000});
 assert.equal(run.status,0,run.stderr+' '+run.stdout);
 return JSON.parse(run.stdout);
}
test('owned scanner delta and impact change together, restore without stale edges',()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-owned-delta-'));
 try{
  const root=path.join(tmp,'fixture');
  const db=path.join(tmp,'private-state','graph.sqlite3');
  const out=path.join(tmp,'private-state','topology.json');
  fs.mkdirSync(root,{recursive:true});
  const sources={
   [SOURCE]:'export const heartbeat = 300;\n',
   [RUNNER]:"import {heartbeat} from './kaidance-company-heartbeat.mjs';\nexport const tick=heartbeat;\n",
   'systemia/organism/kaidance-next-action.mjs':'export const nextAction = 1;\n',
   [TEST]:"import {heartbeat} from '../systemia/organism/kaidance-company-heartbeat.mjs';\n",
   'tests/kaidance-next-action.test.mjs':
     "import {nextAction} from '../systemia/organism/kaidance-next-action.mjs';\n"
  };
  for(const rel of FILES){
   const full=path.join(root,rel);
   fs.mkdirSync(path.dirname(full),{recursive:true});
   fs.writeFileSync(full,sources[rel]);
  }
  fs.writeFileSync(path.join(root,'GRAPHTIA-PILOT-NOTES.txt'),
    'Pinned revision: '+PIN+'\nFive explicitly allowlisted public files only.\n');
  fs.writeFileSync(path.join(root,'SHA256SUMS.txt'),
    FILES.map(rel=>sha(Buffer.from(sources[rel]))+'  '+rel).join('\n')+'\n');
  const args=['--root',root,'--db',db,'--export',out];
  const original=invoke(args);
  assert.equal(original.state,'UPDATED');
  assert.equal(original.rescanned.length,5);
  const base=JSON.parse(fs.readFileSync(out,'utf8'));
  const baseImpact=planOwnedImpact(base,[SOURCE]);
  assert.deepEqual(baseImpact.candidates.map(c=>c.file_path),
    [RUNNER,TEST].sort());
  assert.deepEqual(baseImpact.suggested_tests.map(c=>c.file_path),[TEST]);
  const noop=invoke(args);
  assert.equal(noop.state,'UNCHANGED');
  assert.equal(noop.rescanned.length,0);
  assert.equal(noop.reused.length,5);
  assert.equal(noop.revision_id,original.revision_id);
  const testPath=path.join(root,TEST);
  fs.writeFileSync(testPath,'export const independent = 1;\n');
  const edited=invoke(args);
  assert.equal(edited.state,'UPDATED');
  assert.deepEqual(edited.rescanned,[TEST]);
  assert.equal(edited.reused.length,4);
  assert.notEqual(edited.source_revision,original.source_revision);
  const changedImpact=planOwnedImpact(JSON.parse(fs.readFileSync(out,'utf8')),[SOURCE]);
  assert.deepEqual(changedImpact.candidates.map(c=>c.file_path),[RUNNER]);
  assert.deepEqual(changedImpact.suggested_tests,[]);
  fs.writeFileSync(testPath,sources[TEST]);
  const restored=invoke(args);
  assert.deepEqual(restored.rescanned,[TEST]);
  assert.equal(restored.source_revision,original.source_revision);
  const after=JSON.parse(fs.readFileSync(out,'utf8'));
  assert.deepEqual(planOwnedImpact(after,[SOURCE]).candidates,
    baseImpact.candidates);
  const history=invoke(['--root',root,'--db',db,'--history']);
  assert.equal(history.history.length,3);
  assert.deepEqual(history.history.map(r=>r.revision_id),
    [restored.revision_id,edited.revision_id,original.revision_id]);
  assert.equal(fs.readFileSync(path.join(root,SOURCE),'utf8'),sources[SOURCE]);
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
});
