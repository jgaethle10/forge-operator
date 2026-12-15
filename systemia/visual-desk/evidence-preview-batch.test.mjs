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
