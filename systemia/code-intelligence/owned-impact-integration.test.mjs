import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {planOwnedImpact} from './owned-impact.mjs';
import {adviseSabanCodeChange} from '../saban/code-impact-advisor.mjs';

const repoRoot=path.resolve(fileURLToPath(new URL('../../',import.meta.url)));
const scanner=path.join(repoRoot,'tools/systemia_architecture_scan.py');
const cli=path.join(repoRoot,'systemia/code-intelligence/owned-impact-cli.mjs');

test('existing Systemia scanner -> owned planner -> Saban advisory has source-backed candidates',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'owned-code-impact-'));
  try{
    fs.mkdirSync(path.join(root,'src'));
    fs.mkdirSync(path.join(root,'tests'));
    fs.writeFileSync(path.join(root,'src/core.mjs'),'export const heartbeat = 300;\n');
    fs.writeFileSync(path.join(root,'src/runner.mjs'),
      "import {heartbeat} from './core.mjs';\nexport const tick = heartbeat;\n");
    fs.writeFileSync(path.join(root,'tests/runner.test.mjs'),
      "import {tick} from '../src/runner.mjs';\n");
    const scan=spawnSync('python3',[scanner,'--root',root],{encoding:'utf8',timeout:30000});
    assert.equal(scan.status,0,scan.stderr);
    const snapshot=JSON.parse(scan.stdout);
    assert.equal(snapshot.scan_mode,'static_only');
    const impact=planOwnedImpact(snapshot,['src/core.mjs']);
    assert.equal(impact.state,'ADVISORY_PARTIAL_STATIC');
    assert.deepEqual(impact.candidates.map(c=>c.file_path),[
      'src/runner.mjs','tests/runner.test.mjs'
    ]);
    assert.equal(impact.suggested_tests[0].chain[0].source_location,'src/runner.mjs:1');
    assert.equal(impact.suggested_tests[0].chain[1].source_location,'tests/runner.test.mjs:1');
    const advice=adviseSabanCodeChange({
      topology:snapshot,changedFiles:['src/core.mjs'],
      expectedSourceRevision:snapshot.source_revision
    });
    assert.equal(advice.state,'REVIEW_ONLY');
    assert.equal(advice.deployment_authorized,false);
    const file=path.join(root,'topology.json');
    fs.writeFileSync(file,JSON.stringify(snapshot));
    const invocation=spawnSync(process.execPath,[cli,'--topology',file,
      '--changed','src/core.mjs'],{encoding:'utf8',timeout:30000});
    assert.equal(invocation.status,0,invocation.stderr);
    const output=JSON.parse(invocation.stdout);
    assert.deepEqual(output.candidates,impact.candidates);
    assert.deepEqual(output.suggested_tests,impact.suggested_tests);
  }finally{
    fs.rmSync(root,{recursive:true,force:true});
  }
});
