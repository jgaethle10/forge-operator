import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const file=path.resolve(import.meta.dirname,'../systemia/ytp/pilot-lab.html');
const html=fs.readFileSync(file,'utf8');

test('synthetic pilot lab is a mobile browser preview, not public intake',()=>{
  assert.match(html,/<meta name="viewport" content="width=device-width,initial-scale=1">/);
  assert.match(html,/<meta name="robots" content="noindex,nofollow">/);
  assert.match(html,/INTERNAL LAB · SYNTHETIC DATA ONLY/);
  assert.match(html,/No BBSI endorsement or active agreement/);
  assert.match(html,/\.\/partner-pilot\.mjs/);
  assert.doesNotMatch(html,/<form\b|<textarea\b|<input[^>]+type="(?:text|email|password|file|tel)"/i);
});

test('lab does not load remote dependencies, send data or persist browser state',()=>{
  assert.doesNotMatch(html,/fetch\s*\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|indexedDB/i);
  assert.doesNotMatch(html,/<script[^>]+src=|<iframe\b|<link[^>]+href="https?:\/\//i);
  assert.match(html,/authorized_not_sent/);
  assert.match(html,/partnerApproved|partner-approved/);
});

test('pilot lab is outside the public/ tree that GitHub Pages deploys',()=>{
  const root=path.resolve(import.meta.dirname,'..');
  assert.equal(path.relative(path.join(root,'public'),file).startsWith('..'),true);
});
