import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {readMicrocommerce,summarizeMicrocommerce} from './heartbeat-review.mjs';
const now=new Date('2026-11-30T00:00:00Z');
const empty={schema:'evercraft.microcommerce.private-input.v1',observed_at:now.toISOString(),candidates:[]};
test('empty coverage is not revenue',()=>{const r=summarizeMicrocommerce(empty,now);assert.equal(r.status,'review_only');assert.equal(r.candidate_count,0);assert.equal(r.actual_revenue_cents,null);assert.equal(r.dispatch_authorized,false)});
test('stale input held',()=>assert.equal(summarizeMicrocommerce({...empty,observed_at:'2026-11-29T00:00:00Z'},now).status,'stale_input'));
test('default disabled',()=>assert.equal(readMicrocommerce().status,'not_enabled'));
test('bounded input',()=>assert.equal(summarizeMicrocommerce({...empty,candidates:Array(101).fill({})},now).status,'invalid_input'));
test('private file accepted and public file or symlink rejected',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'microcommerce-test-'));
 try{
 const parent=fs.realpathSync(root),dir=path.join(parent,'kaidance-microcommerce'),outDir=path.join(parent,'kaidance-company-heartbeat');
 fs.mkdirSync(dir,{mode:0o700});const file=path.join(dir,'review-input.json');
 fs.writeFileSync(file,JSON.stringify(empty),{mode:0o600});
 assert.equal(readMicrocommerce({outDir,now,enabled:true}).status,'review_only');
 fs.chmodSync(file,0o644);assert.equal(readMicrocommerce({outDir,now,enabled:true}).status,'unsafe_file');
 fs.unlinkSync(file);fs.symlinkSync('/dev/null',file);
 assert.equal(readMicrocommerce({outDir,now,enabled:true}).status,'unreadable_input');
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
