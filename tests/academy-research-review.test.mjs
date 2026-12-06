import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const html = readFileSync(new URL('../public/apps/evercraft-academy/start.html', import.meta.url), 'utf8');
const start = html.indexOf('var researchReviewReady=false;');
const end = html.indexOf('</script>', start);
assert.ok(start >= 0 && end > start);
const reviewScript = html.slice(start, end);

function fixture() {
  const nodes = new Map();
  const $ = id => {
    if (!nodes.has(id)) nodes.set(id, {value:'', checked:false, hidden:true, disabled:true, textContent:'', append(){}});
    return nodes.get(id);
  };
  const research = {history:[{id:1,question:'Q',hypothesis:'H',method:'M',outcome:'failed',result:'private example',evidence:'log',next:'retry',frozen_at:'start',closed_at:'end',extra:'other secret'}]};
  const document = {createElement(){return {value:'',textContent:'',click(){}}}};
  runInNewContext(reviewScript, {$, research, document});
  $('research-review-select').value='1';
  $('research-review-select').onchange();
  $('research-review-preview').onclick();
  return {$, research};
}

test('review packet requires explicit confirmation', () => {
  const {$}=fixture();
  assert.equal($('research-review-editor').hidden,false);
  assert.equal($('research-review-output').hidden,false);
  assert.equal($('research-review-download').disabled,true);
  $('research-review-confirm').checked=true;
  $('research-review-confirm').onchange();
  assert.equal($('research-review-download').disabled,false);
});

test('redaction invalidates consent and never mutates original', () => {
  const {$,research}=fixture();
  $('research-review-confirm').checked=true;
  $('research-review-confirm').onchange();
  $('research-review-result').value='[redacted]';
  $('research-review-result').oninput();
  assert.equal($('research-review-output').hidden,true);
  assert.equal($('research-review-download').disabled,true);
  assert.equal($('research-review-confirm').checked,false);
  $('research-review-refresh').onclick();
  const p=JSON.parse($('research-review-output').textContent);
  assert.equal(p.experiment.result,'[redacted]');
  assert.deepEqual(p.sharing.edited_fields,['result']);
  assert.equal(JSON.stringify(p).includes('private example'),false);
  assert.equal(JSON.stringify(p).includes('other secret'),false);
  assert.equal(research.history[0].result,'private example');
  assert.equal(p.experiment.outcome,'failed');
  assert.ok(Object.values(p.authority).every(x=>x===false));
  assert.equal($('research-review-download').disabled,true);
});

test('empty plan fields and changed selection clear download state', () => {
  const {$}=fixture();
  $('research-review-question').value='';
  $('research-review-refresh').onclick();
  assert.equal($('research-review-output').hidden,true);
  $('research-review-select').value='';
  $('research-review-select').onchange();
  assert.equal($('research-review-editor').hidden,true);
  assert.equal($('research-review-download').disabled,true);
});

test('initialization is guarded until research review bindings are ready', () => {
  assert.ok(html.includes('function researchRender(){if(typeof researchReviewReady!=="undefined"&&researchReviewReady)researchReviewRender();'));
  assert.ok(reviewScript.includes('researchReviewBind();\nresearchReviewReady=true;\nresearchReviewRender();'));
});
