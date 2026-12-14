import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateKeyPairSync } from 'node:crypto';
import { LargeObjectStore } from '../../lineage/large-object.mjs';
import { encodeCompact, reconstructCompact } from './compact-index-packet.mjs';

const chunking={minChunkBytes:256,averageChunkBytes:512,maxChunkBytes:1024};
const records=Array.from({length:20},(_,i)=>({
  id:'lineage-'+i,
  payload:'Root mission: '+i.toString(16).padStart(24,'0')+' '+('shared research evidence ').repeat(20)
}));

test('authenticated compact memory packet survives Lineage chunk storage and exact streaming restore',async()=>{
  const root=await mkdtemp(join(tmpdir(),'memory-packet-lineage-'));
  try{
    const {privateKey,publicKey}=generateKeyPairSync('ed25519');
    const packet=encodeCompact(records,privateKey);
    const raw=Buffer.from(JSON.stringify(packet));
    const store=new LargeObjectStore(join(root,'.lineage'));
    const stored=await store.putBuffer(raw,{
      logicalName:'authenticated-memory-packet.json',
      mediaType:'application/vnd.evercraft.memory-packet+json',
      chunking
    });
    const verified=await store.verify(stored.manifest_id);
    assert.equal(verified.ok,true);
    assert.equal(verified.content_sha256,stored.content_sha256);
    const target=join(root,'restored','packet.json');
    const materialized=await store.writeToFile(stored.manifest_id,target);
    assert.equal(materialized.content_sha256,stored.content_sha256);
    const restored=await readFile(target);
    assert.deepEqual(restored,raw);
    assert.deepEqual(reconstructCompact(restored,publicKey,packet.manifestPin),records);
    const second=await store.putBuffer(raw,{
      logicalName:'authenticated-memory-packet.json',
      mediaType:'application/vnd.evercraft.memory-packet+json',
      chunking
    });
    assert.equal(second.reused_chunks,second.chunk_count);
  }finally{
    await rm(root,{recursive:true,force:true});
  }
});

test('Lineage rejects corrupted packet storage before application-level reconstruction',async()=>{
  const root=await mkdtemp(join(tmpdir(),'memory-packet-lineage-corrupt-'));
  try{
    const {privateKey,publicKey}=generateKeyPairSync('ed25519');
    const packet=encodeCompact(records,privateKey);
    const raw=Buffer.from(JSON.stringify(packet));
    const store=new LargeObjectStore(join(root,'.lineage'));
    const stored=await store.putBuffer(raw,{chunking});
    const manifest=await store.readManifest(stored.manifest_id);
    const victim=manifest.chunks[0];
    await writeFile(store.chunkPath(victim.id),Buffer.from('corrupted'));
    await assert.rejects(()=>store.verify(stored.manifest_id),/digest mismatch/i);
    await assert.rejects(()=>store.writeToFile(stored.manifest_id,join(root,'bad.json')),/digest mismatch/i);
    assert.throws(()=>reconstructCompact(Buffer.from('corrupted'),publicKey,packet.manifestPin));
  }finally{
    await rm(root,{recursive:true,force:true});
  }
});
