import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {normalizeVisualStory} from '../systemia/visual-desk/factory.mjs';
import {inspectVisualCustody} from '../systemia/mcp/fabric-visual-custody-inventory.mjs';
import {openVisualRecovery,visualCustodyFingerprint} from '../systemia/mcp/fabric-visual-recovery.mjs';

const origin='https://fixture.invalid/visuals';
function fixture(fn){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'visual-recovery-'));
 const auth=path.join(root,'authority');fs.mkdirSync(auth);fs.chmodSync(auth,0o755);
 const lockPath=path.join(auth,'visual.lock');fs.writeFileSync(lockPath,'');fs.chmodSync(lockPath,0o644);
 const stateDir=path.join(root,'state');fs.mkdirSync(stateDir,{mode:0o700});
 const opt={stateDir,origin,lockOptions:{lockPath,ownerUid:process.getuid()}};
 const source=normalizeVisualStory({schema:'evercraft.visual-story.v1',slug:'fixture-story',
  title:'Synthetic recovered story',evidenceState:'synthetic',sourceRefs:['fixture:synthetic'],
  points:[{lat:0,lon:0}],publishedAt:'2026-01-01T00:00:00Z'});
 const dir=path.join(stateDir,source.slug);fs.mkdirSync(dir);
 const base=origin+'/'+source.slug+'/';
 const assets=Object.fromEntries(['feed','square','story','motionStage','graphicsPlan'].map(k=>{
  fs.writeFileSync(path.join(dir,k+'.asset'),'synthetic '+k);return [k,base+k+'.asset'];
 }));
 fs.writeFileSync(path.join(dir,'index.html'),'synthetic story');
 fs.writeFileSync(path.join(dir,'story.json'),JSON.stringify(source));
 fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify({schema:'evercraft.visual-story.manifest.v3',
  slug:source.slug,storyDigest:source.digest,canonicalUrl:base,assets}));
 fs.writeFileSync(path.join(stateDir,'index.html'),'synthetic landing');
 fs.writeFileSync(path.join(stateDir,'index.json'),'{"count":0,"stories":[]}');
 const inventory=inspectVisualCustody(opt);
 assert.equal(inventory.ok,true);
 const expectedFingerprint=visualCustodyFingerprint(inventory,origin);
 const sessions=[];
 const open=overrides=>{
  const s=openVisualRecovery({...opt,expectedFingerprint,...overrides});sessions.push(s);return s;
 };
 try{return fn({root,dir,opt,expectedFingerprint,inventory,open});}
 finally{for(const s of sessions)s.close();fs.rmSync(root,{recursive:true,force:true});}
}
const outside=f=>spawnSync('/usr/bin/flock',['-xn','-E','75',f.opt.lockOptions.lockPath,'/bin/true'],{stdio:'ignore'}).status;
test('recover exact witness into memory without altering any existing visual files',()=>fixture(f=>{
 const s=f.open();assert.equal(s.canRecover,true);assert.equal(s.authority,'held');
 assert.equal(outside(f),75);assert.equal(s.storageMutated,false);assert.equal(s.publicationAuthority,false);
 const index=s.readIndex();assert.equal(index.count,1);assert.equal(index.stories[0].slug,'fixture-story');
 assert.equal(index.stories[0].title,'Synthetic recovered story');assert.equal(index.stories[0].publicationAuthority,false);
 index.stories.length=0;assert.equal(s.readIndex().count,1);
 assert.deepEqual(inspectVisualCustody(f.opt).files,f.inventory.files);
 assert.equal(fs.readFileSync(path.join(f.opt.stateDir,'index.json'),'utf8'),'{"count":0,"stories":[]}');
}));
test('competing recovery cannot open; explicit successor reopens identical custody after close',()=>fixture(f=>{
 const a=f.open();const b=f.open();assert.equal(b.authority,'contended');assert.equal(b.canRecover,false);
 a.close();a.close();assert.equal(outside(f),0);assert.throws(()=>a.readIndex(),/visual_recovery_closed/);
 assert.equal(b.canRecover,false);
 const c=f.open();assert.equal(c.fingerprint,f.expectedFingerprint);assert.equal(c.readIndex().count,1);
}));
test('missing or wrong independently retained witness denies recovery and releases authority',()=>fixture(f=>{
 const a=f.open({expectedFingerprint:undefined});assert.equal(a.admission,'witness_required');
 assert.equal(outside(f),0);
 const b=f.open({expectedFingerprint:'0'.repeat(64)});assert.equal(b.admission,'witness_mismatch');
 assert.equal(b.canRecover,false);assert.equal(outside(f),0);
}));
test('consistent but changed asset bytes invalidate the exact custody witness',()=>fixture(f=>{
 fs.writeFileSync(path.join(f.dir,'feed.asset'),'different bytes');
 const changed=inspectVisualCustody(f.opt);assert.equal(changed.ok,true);
 assert.notEqual(visualCustodyFingerprint(changed,origin),f.expectedFingerprint);
 const s=f.open();assert.equal(s.admission,'witness_mismatch');assert.equal(outside(f),0);
 assert.equal(fs.readFileSync(path.join(f.dir,'feed.asset'),'utf8'),'different bytes');
}));
test('invalid custody, missing root and missing lock fail closed without provisioning',()=>fixture(f=>{
 fs.unlinkSync(path.join(f.dir,'feed.asset'));
 const a=f.open();assert.equal(a.admission,'custody_rejected');assert.equal(outside(f),0);
 const absent=path.join(f.root,'absent');
 const b=f.open({stateDir:absent});assert.equal(b.canRecover,false);assert.equal(fs.existsSync(absent),false);
 fs.unlinkSync(f.opt.lockOptions.lockPath);
 const c=f.open();assert.equal(c.authority,'unavailable');assert.equal(c.canRecover,false);
 assert.equal(fs.existsSync(f.opt.lockOptions.lockPath),false);
}));
