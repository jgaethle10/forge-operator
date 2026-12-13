import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inspectDefaultPaths } from './install-guard.mjs';

function fixture(fn) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(),'sovereign-guard-'));
  try { fn(home); } finally { fs.rmSync(home,{recursive:true,force:true}); }
}

test('fresh home is collision free but never authorizes installation',()=>fixture(home=>{
  const result=inspectDefaultPaths(home);
  assert.equal(result.checks.length,6);
  assert.equal(result.collisionFree,true);
  assert.equal(result.installAuthorized,false);
  assert.deepEqual(fs.readdirSync(home),[]);
}));
test('existing install or state is held without changes',()=>fixture(home=>{
  const target=path.join(home,'.local/share/evercraft/forge-operator');
  fs.mkdirSync(target,{recursive:true});fs.writeFileSync(path.join(target,'sentinel'),'preserve');
  const r=inspectDefaultPaths(home);
  assert.equal(r.collisionFree,false);assert.equal(r.checks[0].status,'existing_target');
  assert.equal(fs.readFileSync(path.join(target,'sentinel'),'utf8'),'preserve');
}));
test('dangling parent symlink is blocked',()=>fixture(home=>{
  fs.symlinkSync(path.join(home,'missing'),path.join(home,'.local'));
  assert.equal(inspectDefaultPaths(home).checks[0].status,'blocked_symlink');
}));
test('nondirectory parent is blocked',()=>fixture(home=>{
  fs.writeFileSync(path.join(home,'.config'),'preserve');
  assert.equal(inspectDefaultPaths(home).checks[2].status,'blocked_parent_type');
}));
test('existing service file is held',()=>fixture(home=>{
  const d=path.join(home,'.config/systemd/user');fs.mkdirSync(d,{recursive:true});
  fs.writeFileSync(path.join(d,'evercraft-local-organism.service'),'preserve');
  assert.equal(inspectDefaultPaths(home).checks[3].status,'existing_target');
}));
test('permission failure is not interpreted as absence',()=>fixture(home=>{
  const stat=p=>{if(p===home)return fs.lstatSync(p);throw Object.assign(new Error('denied'),{code:'EACCES'});};
  assert.equal(inspectDefaultPaths(home,stat).collisionFree,false);
  assert.equal(inspectDefaultPaths(home,stat).checks[0].status,'unreadable');
}));
test('relative and root home rejected',()=>{
  assert.throws(()=>inspectDefaultPaths('.'));assert.throws(()=>inspectDefaultPaths('/'));
});
