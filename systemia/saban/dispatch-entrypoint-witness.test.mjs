import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {ENTRY,observeDispatcherProcess,pinnedDispatcherExpectation} from './dispatch-entrypoint-witness.mjs';

test('real isolated Linux Node process: current entrypoint matches pin, changed bytes hold', {skip:process.platform!=='linux'}, async t=>{
  const repo=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'saban-entrypoint-')));
  const entry=path.join(repo,ENTRY);
  fs.mkdirSync(path.dirname(entry),{recursive:true});
  const bytes="process.stdout.write('ready\\n'); setInterval(()=>{},1000);\n";
  fs.writeFileSync(entry,bytes);
  const git=args=>execFileSync('git',['-C',repo,...args],{stdio:['ignore','pipe','ignore']}).toString().trim();
  git(['init']);git(['add',ENTRY]);
  git(['-c','user.name=Proof','-c','user.email=proof@example.invalid','commit','-m','fixture']);
  const commit=git(['rev-parse','HEAD']);
  const pin=pinnedDispatcherExpectation(repo,commit);
  assert.equal(pin,'sha256:'+createHash('sha256').update(bytes).digest('hex'));
  const child=spawn(process.execPath,[entry,'synthetic-private-argument'],{stdio:['ignore','pipe','ignore']});
  const closed=once(child,'close');
  t.after(async()=>{child.kill();await closed;fs.rmSync(repo,{recursive:true,force:true});});
  await once(child.stdout,'data');
  const good=observeDispatcherProcess({pid:child.pid,repo,expectedSha256:pin});
  assert.equal(good.status,'observed_entrypoint_matched',JSON.stringify(good));
  assert.equal(good.process_identity_stable,true);
  assert.equal(good.loaded_code_verified,false);
  assert.equal(good.work_completed_verified,false);
  assert.equal(JSON.stringify(good).includes('synthetic-private-argument'),false);
  const nnp=/^NoNewPrivs:\s+([01])$/m.exec(fs.readFileSync('/proc/'+child.pid+'/status','utf8'));
  assert.equal(good.kernel_no_new_privileges_observation,nnp?(nnp[1]==='1'?'enabled':'disabled'):'unverified');
  assert.equal(good.kernel_no_new_privileges_verified,nnp?.[1]==='1');
  assert.equal(good.os_uid_expectation_supplied,false);
  assert.equal(good.os_uid_matched,false);
  assert.equal(good.filesystem_confinement_verified,false);
  const uid=process.getuid();
  // The synthetic child inherits the test user's credentials. No setuid,
  // credential changes, or privileged test process is required.
  if(uid>0 && process.geteuid()===uid){
    const matched=observeDispatcherProcess({pid:child.pid,repo,expectedSha256:pin,expectedUid:uid});
    assert.equal(matched.status,'observed_entrypoint_matched',JSON.stringify(matched));
    assert.equal(matched.os_uid_matched,true);
    assert.equal(matched.filesystem_write_attribution_verified,false);
    assert.equal(matched.filesystem_confinement_verified,false);
    assert.equal(Object.hasOwn(matched,'expectedUid'),false);
  }
  const wrong=observeDispatcherProcess({pid:child.pid,repo,expectedSha256:pin,expectedUid:uid===1?2:1});
  assert.equal(wrong.status,'hold');
  assert.equal(wrong.reason,'process_uid_mismatch');
  assert.equal(wrong.os_uid_matched,false);
  for(const expectedUid of [0,-1,1.5,'1000',null,4294967295]){
    const invalid=observeDispatcherProcess({pid:child.pid,repo,expectedSha256:pin,expectedUid});
    assert.equal(invalid.status,'hold');
    assert.equal(invalid.reason,'invalid_nonroot_uid_expectation');
  }
  fs.appendFileSync(entry,'// changed after launch\n');
  const changed=observeDispatcherProcess({pid:child.pid,repo,expectedSha256:pin});
  assert.equal(changed.status,'hold');
  assert.equal(changed.reason,'entrypoint_digest_mismatch');
  const other=observeDispatcherProcess({pid:process.pid,repo,expectedSha256:pin});
  assert.equal(other.status,'hold');
  assert.equal(other.current_entrypoint_bytes_matched,false);
  assert.equal(observeDispatcherProcess({pid:0,repo,expectedSha256:pin}).status,'hold');
});


test('disposable Linux workspace: same account does not restrict file opens to a designated directory', {skip:process.platform!=='linux',timeout:10000}, async t=>{
  const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'saban-workspace-proof-')));
  const assigned=path.join(root,'assigned'), sibling=path.join(root,'sibling');
  fs.mkdirSync(assigned);fs.mkdirSync(sibling);
  const allowed=path.join(assigned,'fixture.txt'), outside=path.join(sibling,'fixture.txt');
  const entry=path.join(root,ENTRY);
  fs.mkdirSync(path.dirname(entry),{recursive:true});
  // All paths are private test fixtures. Never target a live user directory.
  fs.writeFileSync(entry,`import fs from 'node:fs';
    const files=${JSON.stringify([allowed,outside])};
    const fds=files.map(file=>fs.openSync(file,'wx'));
    fds.forEach(fd=>fs.writeSync(fd,'synthetic fixture'));
    process.stdout.write(JSON.stringify(fds)+'\\n');
    setInterval(()=>{},1000);
  `);
  const child=spawn(process.execPath,[entry],{stdio:['ignore','pipe','ignore']});
  const closed=once(child,'close');
  t.after(async()=>{child.kill();await closed;fs.rmSync(root,{recursive:true,force:true});});
  const [message]=await once(child.stdout,'data');
  const fds=JSON.parse(String(message));
  assert.equal(fds.length,2);
  assert.equal(new Set(fds).size,2);
  const status=fs.readFileSync('/proc/'+child.pid+'/status','utf8');
  const uidLine=/^Uid:\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)$/m.exec(status);
  assert.ok(uidLine);
  assert.equal(Number(uidLine[1]),process.getuid());
  assert.equal(Number(uidLine[2]),process.geteuid());
  for(const [i,file] of [allowed,outside].entries()){
    const fd=fds[i];assert.ok(Number.isSafeInteger(fd)&&fd>=3);
    const procFd='/proc/'+child.pid+'/fd/'+fd;
    const observed=fs.statSync(procFd,{bigint:true});
    const expected=fs.statSync(file,{bigint:true});
    assert.equal(observed.dev,expected.dev);
    assert.equal(observed.ino,expected.ino);
    const info=fs.readFileSync('/proc/'+child.pid+'/fdinfo/'+fd,'utf8');
    const flags=/^flags:\s+([0-7]+)$/m.exec(info);
    assert.ok(flags);
    assert.equal(parseInt(flags[1],8)&3,1,'write-only descriptor');
    assert.equal(fs.readFileSync(file,'utf8'),'synthetic fixture');
  }
  const receipt=observeDispatcherProcess({pid:child.pid,repo:root,
    expectedSha256:'sha256:'+createHash('sha256').update(fs.readFileSync(entry)).digest('hex')});
  assert.equal(receipt.status,'observed_entrypoint_matched');
  assert.equal(receipt.filesystem_confinement_verified,false);
  assert.equal(receipt.filesystem_write_attribution_verified,false);
});
