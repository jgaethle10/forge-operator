import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {renderPacket,materialize} from './materialize-visuals.mjs';
const input=new URL('./visual-data.json',import.meta.url);
const packet=JSON.parse(fs.readFileSync(input,'utf8'));
test('six source-bound deterministic candidates, held status retained',()=>{
 const a=renderPacket(packet);assert.equal(a.length,6);assert.deepEqual(a,renderPacket(packet));
 assert.equal(a.find(x=>x.id==='05-redd-counts').reviewState,'held');
 assert.ok(a.every(x=>x.sourceRefs.length&&x.svg.includes('width="1080" height="1350"')));
});
for(const [name,mutate] of [
 ['authority escalation',p=>p.publicationAuthority=true],
 ['duplicate id',p=>p.cards[1].id=p.cards[0].id],
 ['path escape',p=>p.cards[0].id='../outside'],
 ['string number',p=>p.cards[0].values[0]='123'],
 ['negative number',p=>p.cards[0].values[0]=-1],
 ['label mismatch',p=>p.cards[0].labels.pop()],
 ['unsafe source',p=>p.cards[0].sourceRefs=['javascript:alert(1)']],
 ['unsupported evidence',p=>p.cards[0].evidenceState='proven'],
])test('reject '+name,()=>{const p=structuredClone(packet);mutate(p);assert.throws(()=>renderPacket(p))});
test('escape markup',()=>{const p=structuredClone(packet);p.cards[0].title='<script>bad</script>';assert.ok(!renderPacket(p)[0].svg.includes('<script>'))});
test('private directory, digests and no overwrite',()=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'research-visual-test-'));try{
 const target=path.join(root,'out');const index=materialize(input,target);
 assert.equal(index.publicationAuthority,false);assert.equal(index.transportVerified,false);
 assert.equal(index.assets.length,6);assert.equal(fs.statSync(target).mode&0o777,0o700);
 for(const a of index.assets){const file=path.join(target,a.file);const b=fs.readFileSync(file);assert.equal(a.sha256,createHash('sha256').update(b).digest('hex'));assert.equal(a.bytes,b.length);assert.equal(fs.statSync(file).mode&0o777,0o600)}
 assert.throws(()=>materialize(input,target));
 }finally{fs.rmSync(root,{recursive:true,force:true})}});
