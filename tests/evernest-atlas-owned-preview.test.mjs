import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const file = 'public/apps/evernest-atlas/index.html';
const html = fs.readFileSync(file, 'utf8');

test('EverNest Atlas owned preview is private, portable and actionable', () => {
  assert.match(html, /EverNest Atlas/);
  assert.match(html, /30\/60\/90-day stability plan/);
  assert.match(html, /browser-local only/i);
  assert.match(html, /No ads or analytics/);
  assert.match(html, /not a promise/i);
  assert.match(html, /next 30 days/i);
  assert.match(html, /Days 31–60/);
  assert.match(html, /Days 61–90/);
  assert.match(html, /Export plan/);
  assert.match(html, /Import plan/);
  assert.match(html, /evercraft\.evernest-atlas\.plan\.v1/);
  assert.match(html, /application\/json/);
  assert.doesNotMatch(html, /fetch\s*\(/);
  assert.doesNotMatch(html, /XMLHttpRequest/);
  assert.doesNotMatch(html, /<form[^>]+action=/i);
});

test('EverNest Atlas has responsive and accessible interaction markers', () => {
  assert.match(html, /<meta name="viewport"/);
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /aria-labelledby=/);
  assert.match(html, /prefers-reduced-motion/);
  assert.match(html, /button:focus-visible/);
  assert.match(html, /@media\(max-width:550px\)/);
});
