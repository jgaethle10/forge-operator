import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {buildEvidencePreviewBatch,writeEvidencePreviewBatch} from './evidence-preview-batch.mjs';
const stories=JSON.parse(fs.readFileSync(new URL('./evidence-preview/stories.json',import.meta.url),'utf8'));
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
test('three real source-bound stories yield nine deterministic visual assets and digest-bound source snapshots',()=>{
  const a=buildEvidencePreviewBatch(stories),b=buildEvidencePreviewBatch(stories);
  assert.deepEqual(a,b);
  assert.equal(a.index.count,3);
  assert.equal(a.index.assetCount,9);
  assert.equal(a.assets.size,12);
  assert.equal(a.index.publicationAuthority,false);
  assert.equal(a.index.productionAuthority,false);
  for(const entry of a.index.entries){
    assert.equal(entry.publicationAuthority,false);
    assert.equal(entry.sourceSha256,sha(a.assets.get(entry.sourceFile)));
    for(const asset of entry.assets){
      assert.equal(asset.sha256,sha(a.assets.get(asset.file)));
      assert.equal(asset.bytes,Buffer.byteLength(a.assets.get(asset.file)));
    }
  }
});
test('rejects duplicate identities and invalid later records rather than issuing a partial batch',()=>{
  assert.throws(()=>buildEvidencePreviewBatch([stories[0],stories[0]]),/duplicate/);
  assert.throws(()=>buildEvidencePreviewBatch([stories[0],{...stories[1],sourceRefs:[]}]),/source references/);
  assert.throws(()=>buildEvidencePreviewBatch([{...stories[0],id:'../escape'}]),/invalid evidence card/);
});
test('private local output contains only exact digest-bound previews and source snapshots',t=>{
  const {directory,index}=writeEvidencePreviewBatch(stories);
  t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
  assert.equal(fs.statSync(directory).mode&0o777,0o700);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(directory,'index.json'),'utf8')),index);
  for(const entry of index.entries){
    for(const asset of entry.assets){
      const file=path.join(directory,asset.file);
      assert.equal(fs.statSync(file).mode&0o777,0o600);
      assert.equal(sha(fs.readFileSync(file)),asset.sha256);
    }
  }
});


test('Hanford source-bound candidate batch uses existing Visual Desk renderer in all three formats',t=>{
  const salmon=JSON.parse(fs.readFileSync(new URL('./evidence-preview/hanford-salmon.json',import.meta.url),'utf8'));
  assert.equal(salmon.length,5);
  assert.deepEqual(salmon.map(s=>s.rows.map(r=>r.value)),[
    [65991,74717,61793],[0.852,0.407,0.67],[100,36.5],[75656,20181],[7.1,10.5,34.1]
  ]);
  assert.deepEqual(salmon.map(s=>s.state),['reported','modeled','modeled','reported','reported']);
  assert.ok(salmon.every(s=>s.sourceRefs.some(r=>r.includes('/blob/b79097dbdbe490817ef400dd5eca7d0b60ec62d6/research/earth-pulse/hanford-salmon/visual-data.json'))));
  assert.ok(!salmon.some(s=>s.id.includes('redd')));
  const batch=buildEvidencePreviewBatch(salmon);
  assert.deepEqual(batch,buildEvidencePreviewBatch(salmon));
  assert.equal(batch.index.count,5);assert.equal(batch.index.assetCount,15);
  assert.equal(batch.index.publicationAuthority,false);
  assert.equal(batch.index.productionAuthority,false);
  const {directory,index}=writeEvidencePreviewBatch(salmon);
  t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
  assert.deepEqual(index,batch.index);
  for(const entry of index.entries){
    assert.equal(entry.status,'editorial_review_required');
    assert.equal(entry.publicationAuthority,false);
    assert.equal(sha(fs.readFileSync(path.join(directory,entry.sourceFile))),entry.sourceSha256);
    for(const asset of entry.assets){
      const bytes=fs.readFileSync(path.join(directory,asset.file));
      assert.equal(sha(bytes),asset.sha256);
      assert.equal(bytes.length,asset.bytes);
      assert.ok(bytes.toString().includes('width="1080" height="'+({feed:1350,square:1080,story:1920}[asset.format])+'"'));
      assert.ok(bytes.toString().includes('REVIEW PREVIEW'));
    }
  }
});
