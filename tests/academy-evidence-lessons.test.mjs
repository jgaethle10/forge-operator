import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const catalog=JSON.parse(read('docs/education/academy-evidence-lessons.v1.json'));
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
test('catalog IDs, evidence limitations, exercises, and media gates',()=>{
 assert.equal(new Set(catalog.lessons.map(l=>l.id)).size,catalog.lessons.length);
 for(const l of catalog.lessons){
  assert.ok(l.source.limits&&l.source.grade&&l.steps.length&&l.rubric.length&&l.narration&&l.shotPlan.length);
  assert.equal(l.media.state,'not_rendered');assert.equal(l.media.asset,null);
 }
});
for(const [path,audience] of [["public/apps/evercraft-academy/start.html","engineer"],["public/apps/evercraft-academy/index.html","training"],["public/partners/index.html","partner"]]){
 test(audience+' renders exactly its shared lesson projection with no script or media requests',()=>{
  const html=read(path);
  const blocks=[...html.matchAll(/<!-- academy-evidence-lessons:start -->[\s\S]*?<!-- academy-evidence-lessons:end -->/g)];
  assert.equal(blocks.length,1);
  const block=blocks[0][0];
  const expected=catalog.lessons.filter(l=>l.audiences.includes(audience));
  assert.deepEqual([...block.matchAll(/data-lesson-id="([^"]+)"/g)].map(m=>m[1]),expected.map(l=>l.id));
  for(const l of expected){
   for(const value of [l.title,l.objective,l.explanation,l.scenario,l.question,l.answer,l.narration,l.source.limits,...l.steps,...l.rubric])assert.ok(block.includes(escape(value)),l.id+' projection drift');
  }
  assert.ok(!/<(?:script|iframe|video|audio|img)\b/i.test(block));
  assert.ok(block.includes('Video and voice production pending.'));
 });
}

import {validate,project,render,targets} from '../scripts/academy-project-lessons.mjs';
test('canonical generator matches all published candidate projections and is idempotent',()=>{
 validate(catalog);
 for(const [path,a] of targets){const html=read(path);assert.equal(project(html,catalog,a),html);assert.equal(project(project(html,catalog,a),catalog,a),html);}
});
test('reject incomplete, duplicate, misrouted or unsupported media lessons',()=>{
 for(const mutate of [c=>c.lessons.push(c.lessons[0]),c=>delete c.lessons[0].source.limits,c=>c.lessons[0].audiences.push('admin'),c=>c.lessons[0].media.asset='fake.mp4',c=>c.lessons[0].rubric=[]]){
  const c=structuredClone(catalog);mutate(c);assert.throws(()=>validate(c));
 }
 assert.throws(()=>project('missing',catalog,'engineer'));
 assert.throws(()=>project(render(catalog,'engineer').repeat(2),catalog,'engineer'));
});
test('text remains inert even if a lesson contains HTML-like markup',()=>{
 const c=structuredClone(catalog);c.lessons[0].title='<script>alert("test")</script>';
 const html=render(c,'engineer');assert.ok(html.includes('&lt;script&gt;'));assert.ok(!html.includes('<script>'));
});

import {prepare,writePacket} from '../scripts/academy-fallen-handoff.mjs';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
test('Fallen packets use exact narration and version-bound digests, never dispatch',()=>{
 const packets=prepare(catalog);assert.equal(packets.length,catalog.lessons.length);
 for(const [i,p] of packets.entries()){
  const l=catalog.lessons[i];assert.equal(p.id,l.id);assert.equal(p.script,l.narration.trim());
  assert.equal(p.brief.scriptSha256,createHash('sha256').update(p.script).digest('hex'));
  assert.equal(p.brief.lessonSha256,createHash('sha256').update(JSON.stringify(l)).digest('hex'));
  assert.equal(p.brief.catalogVersion,catalog.version);assert.equal(p.brief.renderAuthorized,false);assert.equal(p.brief.publishAuthorized,false);
  assert.equal(p.brief.audition.offlineOnly,true);assert.equal(p.brief.audition.noSubstitute,true);
 }
});
test('Fallen private export is exclusive and does not create audio or publish receipts',()=>{
 const root=mkdtempSync(join(tmpdir(),'academy-fallen-test-'));
 try{
  const dest=join(root,'candidate');assert.equal(writePacket(catalog,dest),catalog.lessons.length);
  const index=JSON.parse(readFileSync(join(dest,'index.json'),'utf8'));assert.equal(index.executionAuthorized,false);
  for(const item of index.items){assert.ok(existsSync(join(dest,item.id,'narration.txt')));assert.ok(!existsSync(join(dest,item.id,'private-auditions')));}
  assert.throws(()=>writePacket(catalog,dest));
 }finally{rmSync(root,{recursive:true,force:true});}
});
