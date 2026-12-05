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
