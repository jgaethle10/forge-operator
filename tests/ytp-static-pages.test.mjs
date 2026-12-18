import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const publicPage=readFileSync(new URL('../public/ytp/index.html',import.meta.url),'utf8');
const partnerPreview=readFileSync(new URL('../public/ytp-preview/index.html',import.meta.url),'utf8');
test('YTP public page has independent branding',()=>{assert.match(publicPage,/<title>Yakima Tax Pros/);assert.doesNotMatch(publicPage,/Distler/i)});
test('public page does not collect personal tax data',()=>{assert.doesNotMatch(publicPage,/<form\b/i);assert.doesNotMatch(publicPage,/<input\b/i);assert.match(publicPage,/not yet accepting requests/i)});
test('public page does not claim BBSI endorsement',()=>assert.doesNotMatch(publicPage,/BBSI/i));
test('private concept remains explicitly unendorsed and unlaunched',()=>{assert.match(partnerPreview,/not sponsored, approved, or endorsed by BBSI/i);assert.match(partnerPreview,/noindex,nofollow/i)});
