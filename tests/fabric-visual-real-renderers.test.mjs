// Exercise the production renderer functions, not injected substitutes.
// Local files only. Existing public campaign input is a rendering fixture, not a live offer check.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {inspectVisualCustody} from '../systemia/mcp/fabric-visual-custody-inventory.mjs';
import {visualCustodyFingerprint,openVisualRecovery} from '../systemia/mcp/fabric-visual-recovery.mjs';
import {materializeVisualBundle} from '../systemia/mcp/fabric-visual-materialization.mjs';

const origin='https://fixture.invalid/visuals';
// Same geometry and evidence inputs as the existing factory build regression.
const story={
 schema:'evercraft.visual-story.v1',slug:'cascade-test',
 title:'A visual story should become an owned page in one build',
 subtitle:'Source-backed geography with a share card and a Clip handoff.',
 narrative:'This fixture proves the mechanics without publishing a factual public story.',
 callout:'Visual first. Evidence attached. Owned URL.',evidenceState:'modeled',
 sourceRefs:['https://example.com/source-a','https://example.org/source-b'],
 publishedAt:'2026-10-06T23:00:00.000Z',
 points:[
  {id:'a',label:'Yakima',lat:46.6021,lon:-120.5059,value:20},
  {id:'b',label:'Seattle',lat:47.6062,lon:-122.3321,value:35},
  {id:'c',label:'Portland',lat:45.5152,lon:-122.6784,value:15},
 ],lines:[{from:'a',to:'b'},{from:'a',to:'c'}]
};
const campaign=JSON.parse(fs.readFileSync(new URL('../systemia/graphics-command/campaigns/website-audit-attention.json',import.meta.url),'utf8'));
function fixture(fn){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'visual-real-renderers-'));
 const auth=path.join(root,'authority');fs.mkdirSync(auth);fs.chmodSync(auth,0o755);
 const lockPath=path.join(auth,'visual.lock');fs.writeFileSync(lockPath,'');fs.chmodSync(lockPath,0o644);
 const stateDir=path.join(root,'state');fs.mkdirSync(stateDir,{mode:0o700});
 fs.writeFileSync(path.join(stateDir,'index.html'),'fixture landing');
 fs.writeFileSync(path.join(stateDir,'index.json'),'{"count":0}');
 const opts={stateDir,origin,lockOptions:{lockPath,ownerUid:process.getuid()}};
 const inventory=()=>inspectVisualCustody(opts);
 const before=inventory();assert.equal(before.ok,true);
 const expectedFingerprint=visualCustodyFingerprint(before,origin);
 const run=(kind,input,witness=expectedFingerprint)=>materializeVisualBundle({...opts,kind,input,expectedFingerprint:witness});
 const json=(slug,name)=>JSON.parse(fs.readFileSync(path.join(stateDir,slug,name),'utf8'));
 try{return fn({root,stateDir,opts,inventory,before,run,json,expectedFingerprint});}
 finally{fs.rmSync(root,{recursive:true,force:true});}
}
test('real story renderer commits complete posters, motion, quality reports and Clip handoff',()=>fixture(f=>{
 const r=f.run('story',story);assert.equal(r.status,'materialized',JSON.stringify(r));
 const after=f.inventory();assert.equal(after.ok,true,JSON.stringify(after.issues));
 assert.deepEqual(after.files.filter(x=>!x.path.startsWith(story.slug+'/')),f.before.files);
 const manifest=f.json(story.slug,'manifest.json');
 assert.equal(manifest.storyDigest,r.sourceDigest);
 assert.equal(manifest.scrollStopStatus,'pass');assert.equal(manifest.posterQualityStatus,'pass');
 assert.equal(f.json(story.slug,'clip-handoff.json').publicationAuthority,false);
 assert.equal(f.json(story.slug,'poster-quality-report.json').status,'pass');
 assert.match(fs.readFileSync(path.join(f.stateDir,story.slug,'motion.html'),'utf8'),/__evercraftRenderAt/);
 assert.match(fs.readFileSync(path.join(f.stateDir,story.slug,'poster-feed.svg'),'utf8'),/<svg/);
 assert.equal(r.candidateFingerprint,visualCustodyFingerprint(after,origin));
 assert.equal(f.run('story',story,r.candidateFingerprint).status,'deduped');
 assert.deepEqual(f.inventory().files,after.files);
}));
test('real commercial renderer follows real story without rewriting prior bytes or index; successor recovers both',()=>fixture(f=>{
 const a=f.run('story',story);assert.equal(a.status,'materialized',JSON.stringify(a));
 const prior=f.inventory();
 const b=f.run('campaign',campaign,a.candidateFingerprint);assert.equal(b.status,'materialized',JSON.stringify(b));
 const after=f.inventory();assert.equal(after.ok,true,JSON.stringify(after.issues));
 assert.deepEqual(after.files.filter(x=>!x.path.startsWith(campaign.slug+'/')),prior.files);
 const m=f.json(campaign.slug,'manifest.json');
 assert.equal(m.campaignDigest,b.sourceDigest);assert.equal(m.publicationAuthority,false);
 assert.equal(f.json(campaign.slug,'clip-handoff.json').publicationAuthority,false);
 assert.equal(f.json(campaign.slug,'scroll-stop-report.json').status,'pass');
 for(const asset of ['poster-feed.svg','poster-square.svg','poster-story.svg','poster-hero-wide.svg','poster-social-wide.svg','motion.html']){
  assert.ok(fs.statSync(path.join(f.stateDir,campaign.slug,asset)).size>0);
 }
 const s=openVisualRecovery({...f.opts,expectedFingerprint:b.candidateFingerprint});
 try{
  assert.equal(s.canRecover,true);
  assert.equal(s.readIndex().count,2);
  assert.deepEqual(s.readIndex().stories.map(x=>x.kind).sort(),['commercial_campaign','evidence_story']);
  assert.equal(f.run('story',story,b.candidateFingerprint).status,'standby');
 }finally{s.close();}
 assert.deepEqual(f.inventory().files,after.files);
 assert.equal(fs.readFileSync(path.join(f.stateDir,'index.json'),'utf8'),'{"count":0}');
 assert.equal(fs.readdirSync(f.root).some(n=>n.startsWith('.visual-stage-')),false);
}));
test('actual normalizers reject invalid evidence and campaign input without touching prior files',()=>fixture(f=>{
 const a=f.run('story',{...story,sourceRefs:[]});assert.equal(a.status,'materialization_failed');
 const b=f.run('campaign',{...campaign,priceUsd:0});assert.equal(b.status,'materialization_failed');
 assert.deepEqual(f.inventory().files,f.before.files);
 assert.equal(fs.readdirSync(f.root).some(n=>n.startsWith('.visual-stage-')),false);
}));
