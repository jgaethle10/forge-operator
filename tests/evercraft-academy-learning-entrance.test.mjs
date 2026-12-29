import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
const path=resolve('public/apps/evercraft-academy/learning.html');
const html=readFileSync(path,'utf8');
test('learning entrance reuses the four existing authored doors',()=>{
 const links=[...html.matchAll(/href="([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual(links,['./explorer.html','./index.html','../../aiden-lab/index.html','../infinite-classroom/play/index.html']);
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
