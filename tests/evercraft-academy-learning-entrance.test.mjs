import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,dirname} from 'node:path';
const path=resolve('public/apps/evercraft-academy/learning.html');
const html=readFileSync(path,'utf8');
test('learning entrance reuses the four existing authored doors',()=>{
 const links=[...html.matchAll(/href="([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual(links,['./lessons/copilot-first-meeting.html','./explorer.html','./index.html','../../aiden-lab/index.html','../infinite-classroom/play/index.html','./library.html']);
 for(const link of links) assert.ok(existsSync(resolve(dirname(path),link)),link);
});
test('source-only entrance has no account, scripts, external resources or tracking',()=>{
 assert.match(html,/noindex,nofollow/);
 assert.match(html,/No sign-in here/);
 assert.match(html,/trusted adult/);
 assert.doesNotMatch(html,/<(?:script|iframe|form|input)\b|(?:src|href)="https?:|localStorage|fetch\(/i);
 assert.match(html,/min-height:54px/);
 assert.match(html,/focus-visible/);
});

test('the original guided Copilot lesson is preserved byte for byte',()=>{
 const lesson=resolve(dirname(path),'lessons/copilot-first-meeting.html');
 const bytes=readFileSync(lesson);
 const descriptor=JSON.parse(readFileSync(lesson.replace(/\.html$/,'.json'),'utf8'));
 assert.equal(bytes.length,11195);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),'8ab888b883172ab589c33947e61190ce02f2ad7dd478a307db17fbf6888f8970');
 assert.equal(descriptor.source.sha256,createHash('sha256').update(bytes).digest('hex'));
 assert.equal(descriptor.review.release,'draft_source_only');
 assert.equal(descriptor.review.learner_completion,'not_observed');
 assert.match(bytes.toString('utf8'),/<noscript>/);
});

test('catalog projects only recovered source entries, no held or restricted routes',()=>{
 const base=dirname(path);
 const catalog=JSON.parse(readFileSync(resolve(base,'learning-catalog.json'),'utf8'));
 const library=readFileSync(resolve(base,'library.html'),'utf8');
 const links=[...library.matchAll(/data-lesson="([^"]+)" href="([^"]+)"/g)].map(m=>[m[1],m[2]]);
 assert.equal(catalog.schema,'evercraft.academy.source-catalog.v1');
 assert.equal(new Set(catalog.entries.map(e=>e.id)).size,catalog.entries.length);
 assert.equal(links.length,catalog.entries.length);
 const byId=new Map(links);
 for(const entry of catalog.entries){
  assert.equal(entry.status,'source_preview');
  assert.equal(byId.get(entry.id),entry.href);
  assert.ok(entry.href.startsWith('./')||entry.href.startsWith('../'));
  const target=resolve(base,entry.href);
  assert.ok(target.startsWith(resolve('public')+'/'));
  assert.ok(existsSync(target),entry.href);
  assert.match(entry.observed_blob,/^[a-f0-9]{40}$/);
 }
 for(const held of catalog.held){assert.ok(['held','restricted'].includes(held.status));assert.ok(!held.href);assert.ok(!byId.has(held.id))}
 assert.doesNotMatch(library,/<(?:script|iframe|form|input)\b|(?:src|href)="https?:|localStorage|fetch\(/i);
 assert.match(library,/noindex,nofollow/);
});

test('existing training preview offers a return to the shared learning entrance',()=>{
 const training=readFileSync(resolve(dirname(path),'index.html'),'utf8');
 assert.match(training,/href="\.\/learning\.html"/);
});

import {render as renderEvidenceCatalog,validate as validateEvidenceCatalog} from '../scripts/academy-project-lessons.mjs';
import {prepare as prepareFallenCandidates} from '../scripts/academy-fallen-handoff.mjs';
test('recovered canonical curriculum is complete, source-bound and non-executable',()=>{
 const c=validateEvidenceCatalog(JSON.parse(readFileSync('docs/education/academy-evidence-lessons.v1.json','utf8')));
 assert.equal(c.version,'2026-12-05.3');
 assert.equal(c.status,'candidate_requires_content_and_release_review');
 assert.equal(c.lessons.length,13);
 const packets=prepareFallenCandidates(c);
 assert.equal(packets.length,13);
 for(const [i,p] of packets.entries()){
  assert.equal(p.id,c.lessons[i].id);
  assert.equal(p.script,c.lessons[i].narration.trim());
  assert.equal(p.brief.renderAuthorized,false);
  assert.equal(p.brief.publishAuthorized,false);
  assert.equal(p.brief.scriptSha256,createHash('sha256').update(p.script).digest('hex'));
 }
 const lib=readFileSync(resolve(dirname(path),'library.html'),'utf8');
 for(const l of c.lessons)assert.ok(!lib.includes('data-lesson="'+l.id+'"'));
});

test('review-only curriculum projection exactly matches the existing renderer',()=>{
 const catalog=validateEvidenceCatalog(JSON.parse(readFileSync('docs/education/academy-evidence-lessons.v1.json','utf8')));
 const html=readFileSync('docs/education/academy-shared-curriculum-review.html','utf8');
 const blocks=[...html.matchAll(/<!-- academy-evidence-lessons:start -->[\s\S]*?<!-- academy-evidence-lessons:end -->/g)];
 assert.equal(blocks.length,1);
 assert.equal(blocks[0][0],renderEvidenceCatalog(catalog,'training'));
 assert.equal(catalog.lessons.reduce((n,l)=>n+l.minutes,0),92);
 assert.doesNotMatch(html,/<(?:script|iframe|form|video|audio)\b/i);
 assert.match(html,/CONTENT REVIEW ONLY/);
 assert.match(html,/noindex,nofollow/);
});
