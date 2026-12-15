import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {normalizeVisualStory} from '../systemia/visual-desk/factory.mjs';
import {inspectVisualCustody} from '../systemia/mcp/fabric-visual-custody-inventory.mjs';
import {visualCustodyFingerprint,openVisualRecovery} from '../systemia/mcp/fabric-visual-recovery.mjs';
import {materializeVisualBundle} from '../systemia/mcp/fabric-visual-materialization.mjs';

const origin='https://fixture.invalid/visuals';
const input={schema:'evercraft.visual-story.v1',slug:'new-story',title:'Synthetic story',
 evidenceState:'synthetic',sourceRefs:['fixture:synthetic'],points:[{lat:0,lon:0}],
 publishedAt:'2026-01-01T00:00:00Z'};
function render(raw,{outputRoot,origin}){
 const source=normalizeVisualStory(raw);
 const dir=path.join(outputRoot,source.slug);fs.mkdirSync(dir);
 const base=origin+'/'+source.slug+'/';
 const assets=Object.fromEntries(['feed','square','story','motionStage','graphicsPlan'].map(k=>{
  fs.writeFileSync(path.join(dir,k+'.asset'),'fixture '+k);return [k,base+k+'.asset'];
 }));
 fs.writeFileSync(path.join(dir,'index.html'),'fixture story');
 fs.writeFileSync(path.join(dir,'story.json'),JSON.stringify(source));
 fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify({schema:'evercraft.visual-story.manifest.v3',
  slug:source.slug,storyDigest:source.digest,canonicalUrl:base,assets}));
}
function fixture(fn){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'visual-materialization-'));
 const authority=path.join(root,'authority');fs.mkdirSync(authority);fs.chmodSync(authority,0o755);
 const lockPath=path.join(authority,'visual.lock');fs.writeFileSync(lockPath,'');fs.chmodSync(lockPath,0o644);
 const stateDir=path.join(root,'state');fs.mkdirSync(stateDir,{mode:0o700});
 fs.writeFileSync(path.join(stateDir,'index.html'),'old landing');
 fs.writeFileSync(path.join(stateDir,'index.json'),'{"count":0}');
 render({...input,slug:'old-story'},{outputRoot:stateDir,origin});
 const opt={stateDir,origin,lockOptions:{lockPath,ownerUid:process.getuid()}};
 const before=inspectVisualCustody(opt);assert.equal(before.ok,true);
 const expectedFingerprint=visualCustodyFingerprint(before,origin);
 const run=overrides=>materializeVisualBundle({...opt,expectedFingerprint,kind:'story',input,renderer:render,...overrides});
 try{return fn({root,stateDir,opt,before,expectedFingerprint,run});}
 finally{fs.rmSync(root,{recursive:true,force:true});}
}
const inventory=f=>inspectVisualCustody(f.opt);
const unchanged=f=>assert.deepEqual(inventory(f).files,f.before.files);
const noStage=f=>assert.equal(fs.readdirSync(f.root).some(n=>n.startsWith('.visual-stage-')),false);
test('materialization adds a complete bundle without altering any previous file or stored index',()=>fixture(f=>{
 const r=f.run();assert.equal(r.status,'materialized');assert.equal(r.publicationAuthority,false);
 assert.equal(r.witnessAuthorizationGranted,false);assert.equal(r.liveIndexRewritten,false);
 const after=inventory(f);assert.equal(after.ok,true);assert.equal(after.bundles.length,2);
 assert.deepEqual(after.files.filter(x=>!x.path.startsWith('new-story/')),f.before.files);
 assert.equal(r.candidateFingerprint,visualCustodyFingerprint(after,origin));
 assert.notEqual(r.candidateFingerprint,f.expectedFingerprint);
 assert.equal(f.run().status,'witness_mismatch');
 const dedupe=f.run({expectedFingerprint:r.candidateFingerprint});assert.equal(dedupe.status,'deduped');
 const conflict=f.run({expectedFingerprint:r.candidateFingerprint,input:{...input,title:'different'}});
 assert.equal(conflict.status,'slug_conflict');assert.deepEqual(inventory(f).files,after.files);noStage(f);
}));
test('partial render exception leaves historical root byte-identical and cleans private staging',()=>fixture(f=>{
 const r=f.run({renderer(raw,{outputRoot}){fs.mkdirSync(path.join(outputRoot,raw.slug));fs.writeFileSync(path.join(outputRoot,raw.slug,'partial'),'partial');throw Error('fixture');}});
 assert.equal(r.status,'materialization_failed');unchanged(f);noStage(f);
 assert.equal(f.run().status,'materialized');
}));
test('invalid staged manifest or extra bundle cannot reach live root',()=>fixture(f=>{
 const r=f.run({renderer(raw,opt){render(raw,opt);fs.unlinkSync(path.join(opt.outputRoot,raw.slug,'feed.asset'));}});
 assert.equal(r.status,'stage_rejected');unchanged(f);noStage(f);
 const extra=f.run({renderer(raw,opt){render(raw,opt);render({...raw,slug:'extra-story'},opt);}});
 assert.equal(extra.status,'stage_rejected');unchanged(f);noStage(f);
}));
test('independent recovery lease excludes materialization; absent witness never renders',()=>fixture(f=>{
 const s=openVisualRecovery({...f.opt,expectedFingerprint:f.expectedFingerprint});
 try{
  assert.equal(s.canRecover,true);
  const blocked=f.run({renderer(){assert.fail('must not render');}});
  assert.equal(blocked.status,'standby');assert.equal(blocked.authority,'contended');
 }finally{s.close();}
 assert.equal(f.run({expectedFingerprint:undefined,renderer(){assert.fail('must not render');}}).status,'witness_required');
 unchanged(f);noStage(f);
}));
test('changed custody during staging is detected before commit',()=>fixture(f=>{
 const r=f.run({renderer(raw,opt){
  render(raw,opt);fs.writeFileSync(path.join(f.stateDir,'old-story','feed.asset'),'external fixture change');
 }});
 assert.equal(r.status,'custody_changed_before_commit');assert.equal(fs.existsSync(path.join(f.stateDir,'new-story')),false);
 assert.equal(fs.readFileSync(path.join(f.stateDir,'old-story','feed.asset'),'utf8'),'external fixture change');noStage(f);
}));
