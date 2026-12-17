import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {normalizeVisualStory} from '../systemia/visual-desk/factory.mjs';
import {normalizeCommercialCampaign} from '../systemia/graphics-command/commercial-director.mjs';
import {inspectVisualCustody} from '../systemia/mcp/fabric-visual-custody-inventory.mjs';

const origin='https://fixture.invalid/visuals';
const sha=v=>crypto.createHash('sha256').update(v).digest('hex');
function fixture(fn){
 const stateDir=fs.mkdtempSync(path.join(os.tmpdir(),'visual-custody-'));
 try{return fn(stateDir);}finally{fs.rmSync(stateDir,{recursive:true,force:true});}
}
const json=(file,data)=>fs.writeFileSync(file,JSON.stringify(data));
function indexes(root){
 fs.writeFileSync(path.join(root,'index.html'),'synthetic landing');
 // Deliberately stale: the index is not an authority for recovery.
 json(path.join(root,'index.json'),{count:0,stories:[]});
}
function bundle(root,kind='story'){
 const story=kind==='story';
 const source=story?normalizeVisualStory({schema:'evercraft.visual-story.v1',slug:'fixture-story',title:'Synthetic custody fixture',
  evidenceState:'synthetic',sourceRefs:['fixture:synthetic'],points:[{lat:0,lon:0}],
  publishedAt:'2026-01-01T00:00:00Z'}):normalizeCommercialCampaign({
  schema:'evercraft.commercial-attention-campaign.v1',id:'fixture',slug:'fixture-campaign',
  product:'Fixture',offer:'Fixture offer',offerUrl:'https://fixture.invalid/offer',
  audience:'fixture',priceUsd:1,sourceRefs:['fixture:synthetic'],
  creative:{hook:'Fixture',cta:'Fixture',visualMetaphor:'Fixture'},
  deliverables:Array.from({length:3},()=>({width:1080,height:1080})),
  shots:Array.from({length:3},()=>({durationSec:1,intent:'fixture'}))});
 const dir=path.join(root,source.slug);fs.mkdirSync(dir);
 const base=origin+'/'+source.slug+'/';
 const keys=story?['feed','square','story','motionStage','graphicsPlan']:['feed','social','square','story','site','motion'];
 const assets=Object.fromEntries(keys.map(k=>[k,base+k+'.asset']));
 for(const k of keys)fs.writeFileSync(path.join(dir,k+'.asset'),'synthetic '+k);
 if(story)fs.writeFileSync(path.join(dir,'index.html'),'synthetic story');
 json(path.join(dir,story?'story.json':'campaign.json'),source);
 const manifest={schema:story?'evercraft.visual-story.manifest.v3':'evercraft.commercial-visual.manifest.v1',
  slug:source.slug,assets,...(story?{storyDigest:source.digest,canonicalUrl:base}:{campaignDigest:source.digest,publicationAuthority:false})};
 json(path.join(dir,'manifest.json'),manifest);
 return {dir,source,manifest};
}
function inspect(root){return inspectVisualCustody({stateDir:root,origin});}
function tree(root){
 return Object.fromEntries(fs.readdirSync(root,{recursive:true}).sort().flatMap(n=>{
  const f=path.join(root,n);return fs.lstatSync(f).isFile()?[[n,sha(fs.readFileSync(f))]]:[];
 }));
}
test('inventory preserves both story and campaign bytes and ignores stale index as authority',()=>fixture(root=>{
 indexes(root);bundle(root);bundle(root,'campaign');
 const before=tree(root),r=inspect(root);
 assert.equal(r.ok,true);assert.equal(r.bundles.length,2);
 assert.deepEqual(r.bundles.map(x=>x.kind),['campaign','story']);
 assert.equal(r.content_authenticity_verified,false);assert.equal(r.publication_authority,false);
 assert.equal(r.storage_mutated,false);assert.deepEqual(tree(root),before);
 assert.deepEqual(Object.fromEntries(r.files.map(f=>[f.path,f.sha256])),before);
}));
test('source digest mismatch fails without altering original files',()=>fixture(root=>{
 indexes(root);const b=bundle(root);json(path.join(b.dir,'story.json'),{...b.source,title:'changed'});
 const before=tree(root);assert.deepEqual(inspect(root).issues,['source_digest_mismatch']);
 assert.deepEqual(tree(root),before);
}));
test('missing asset and foreign asset origin fail closed',()=>fixture(root=>{
 indexes(root);const b=bundle(root);
 fs.unlinkSync(path.join(b.dir,'feed.asset'));
 assert.deepEqual(inspect(root).issues,['asset_missing_or_unsafe']);
 fs.writeFileSync(path.join(b.dir,'feed.asset'),'fixture');
 b.manifest.assets.feed='https://other.invalid/feed.asset';
 json(path.join(b.dir,'manifest.json'),b.manifest);
 assert.deepEqual(inspect(root).issues,['asset_origin_mismatch']);
}));
test('symlink, hardlink and nested directory are never admitted as bundle files',()=>fixture(root=>{
 indexes(root);const b=bundle(root);
 const target=path.join(b.dir,'feed.asset'),link=path.join(b.dir,'unsafe.asset');
 fs.symlinkSync(target,link);assert.equal(inspect(root).ok,false);fs.unlinkSync(link);
 fs.linkSync(target,link);assert.equal(inspect(root).ok,false);fs.unlinkSync(link);
 fs.mkdirSync(path.join(b.dir,'nested'));assert.equal(inspect(root).ok,false);
}));
test('unsafe root, unsupported manifest and partial root inventory cannot qualify',()=>fixture(root=>{
 assert.equal(inspect(root).ok,true);
 fs.chmodSync(root,0o755);assert.equal(inspect(root).ok,false);fs.chmodSync(root,0o700);
 const b=bundle(root);assert.deepEqual(inspect(root).issues,['root_index_missing']);
 indexes(root);b.manifest.schema='unknown';json(path.join(b.dir,'manifest.json'),b.manifest);
 assert.deepEqual(inspect(root).issues,['manifest_schema_unsupported']);
}));
