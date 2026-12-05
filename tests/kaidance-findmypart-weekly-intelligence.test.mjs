import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {weeklyWindow,inspectFindMyPartWeekly,findMyPartWeeklyReviewCandidates} from '../systemia/organism/kaidance-findmypart-weekly-intelligence.mjs';
const at=s=>new Date(s);
test('first Monday at 8 Pacific, and previous due remains before the following Monday',()=>{
 assert.deepEqual(weeklyWindow(at('2026-12-07T15:59:59Z')),{week_due:null,next_due_local:'2026-12-07T08:00:00',timezone:'America/Los_Angeles'});
 assert.equal(weeklyWindow(at('2026-12-07T16:00:00Z')).week_due,'2026-12-07');
 assert.equal(weeklyWindow(at('2026-12-14T15:59:59Z')).week_due,'2026-12-07');
 assert.equal(weeklyWindow(at('2026-12-14T16:00:00Z')).week_due,'2026-12-14');
});
test('DST local Monday hour remains stable',()=>{
 assert.equal(weeklyWindow(at('2027-03-15T14:59:59Z')).week_due,'2027-03-08');
 assert.equal(weeklyWindow(at('2027-03-15T15:00:00Z')).week_due,'2027-03-15');
 assert.equal(weeklyWindow(at('2027-11-08T15:59:59Z')).week_due,'2027-11-01');
 assert.equal(weeklyWindow(at('2027-11-08T16:00:00Z')).week_due,'2027-11-08');
});
test('missing binding and stable week key never grant execution',()=>{
 const r=inspectFindMyPartWeekly({directory:'',now:at('2026-12-07T16:01:00Z')});
 assert.equal(r.status,'held_no_private_receipt_binding');
 const [candidate]=findMyPartWeeklyReviewCandidates(r);
 assert.equal(candidate.work_key,'findmypart:weekly-intelligence:2026-12-07');
 assert.equal(candidate.priority,0);
 for(const key of ['execution_authorized','dispatch_authorized','network_authorized','outreach_authorized','purchase_authorized','publication_authorized','delivery_verified'])assert.equal(candidate[key],false);
 const later=inspectFindMyPartWeekly({directory:'',now:at('2026-12-09T20:00:00Z')});
 assert.equal(findMyPartWeeklyReviewCandidates(later)[0].work_key,candidate.work_key);
});
test('private receipt missing, matching no-change brief, corrupted digest, unsafe permissions',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'fmp-weekly-'));
 try{
  const now=at('2026-12-07T17:00:00Z'),week='2026-12-07';
  const inspect=()=>inspectFindMyPartWeekly({now,directory:root});
  assert.equal(inspect().status,'due_receipt_missing');
  assert.equal(inspectFindMyPartWeekly({now:at('2026-12-06T17:00:00Z'),directory:root}).status,'awaiting_first_due');
  const brief=JSON.stringify({schema:'evercraft.findmypart.weekly-intelligence.brief.v1',week,sources:[],opportunities:[]});
  const receipt={schema:'evercraft.findmypart.weekly-intelligence.receipt.v1',week,generated_at:now.toISOString(),brief_sha256:createHash('sha256').update(brief).digest('hex')};
  const b=path.join(root,week+'.brief.json'),r=path.join(root,week+'.receipt.json');
  fs.writeFileSync(b,brief,{mode:0o600});fs.writeFileSync(r,JSON.stringify(receipt),{mode:0o600});
  const result=inspect();
  assert.equal(result.status,'local_brief_digest_matched_delivery_unverified');
  assert.equal(result.opportunity_count,0);
  assert.equal(result.delivery_verified,false);
  fs.appendFileSync(b,' ');
  assert.equal(inspect().status,'held_receipt_unavailable_or_invalid');
  fs.writeFileSync(b,brief);fs.chmodSync(r,0o644);
  assert.equal(inspect().status,'held_receipt_unavailable_or_invalid');
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
