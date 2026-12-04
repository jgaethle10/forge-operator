import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workflow = fs.readFileSync(
  path.join(ROOT,'.github/workflows/evercraft-public-discovery-convergence.yml'), 'utf8'
);
const matched = workflow.match(/^\s+jq -e '\n([\s\S]*?)\n\s+' artifacts\/evercraft-public-discovery-canary\.json >/m);
assert.ok(matched,'source workflow must retain a real jq release gate');
const filter = matched[1];

function check(payload) {
  const run = spawnSync('jq',['-e',filter], {
    input:JSON.stringify(payload),
    encoding:'utf8',
    timeout:3000,
  });
  assert.equal(run.error,undefined,'jq is required on the Ubuntu CI runner');
  return run.status === 0;
}
const baseline = () => ({
  passed:true,
  state:'verified_public_discovery',
  total_checks:13,
  passed_count:13,
  tests:Array.from({length:13},(_,id)=>({name:'fixture-'+id,pass:true})),
  read_only:true,
  deployment_performed:false,
  customer_data_sent:false,
});

test('production jq gate accepts exactly the 13/13 source-proven safe checks', () => {
  assert.equal(check(baseline()),true);
});
test('production jq gate refuses misleading false-positive or reduced coverage', () => {
  for(const variant of [
    {passed:false},
    {state:'public_discovery_not_converged'},
    {total_checks:12},
    {passed_count:12},
    {tests:Array.from({length:12},(_,id)=>({name:'fixture-'+id,pass:true}))},
    {tests:[...Array.from({length:12},(_,id)=>({name:'fixture-'+id,pass:true})),{name:'bad',pass:false}]},
    {read_only:false},
    {deployment_performed:true},
    {customer_data_sent:true},
  ]) {
    assert.equal(check({...baseline(),...variant}),false,
      'unsafe or reduced test coverage must not satisfy the public release gate');
  }
});
