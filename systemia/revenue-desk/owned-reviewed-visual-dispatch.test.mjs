import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {exactOwnerReview,ownerDispatchReviewedVisual} from './owned-reviewed-visual-dispatch.mjs';
const raw=Buffer.from('fixture exact reviewed raw bytes'),image=Buffer.alloc(64,3);
const fixture={reservationId:'outreach_12345678-1234-1234-1234-123456789abc',raw,image,sender:'owner@example.test',recipient:'buyer@example.test',subject:'Proposed workflow',body:'Here is the proposed improvement.\nReply if interested.',alt:'Sample workflow',challenge:'a'.repeat(32)};
test('interactive challenge binds the exact reservation and MIME bytes',()=>{
 const r=exactOwnerReview(fixture);
 const digest='sha256:'+createHash('sha256').update(raw).digest('hex');
 assert.equal(r.expected,'SEND ONE '+fixture.reservationId+' '+digest+' '+fixture.challenge);
 for(const value of [fixture.sender,fixture.recipient,fixture.subject,fixture.alt,digest])assert.ok(r.display.includes(value));
 assert.notEqual(exactOwnerReview({...fixture,raw:Buffer.from('different')}).expected,r.expected);
 assert.notEqual(exactOwnerReview({...fixture,challenge:'b'.repeat(32)}).expected,r.expected);
});
test('private terminal display escapes control and bidi characters',()=>{
 const r=exactOwnerReview({...fixture,body:'hello\u001b[2J\u202e world'});
 assert.ok(r.display.includes('\\u001b'));
 assert.ok(r.display.includes('\\u202e'));
 assert.ok(!r.display.includes('\u001b'));
 assert.ok(!r.display.includes('\u202e'));
});
test('invalid challenge and oversized visual rejected',()=>{
 assert.throws(()=>exactOwnerReview({...fixture,challenge:'bad'}),/review_input_hold/);
 assert.throws(()=>exactOwnerReview({...fixture,image:Buffer.alloc(1048577)}),/review_input_hold/);
});
test('noninteractive worker cannot invoke owner consent or provider transport',async()=>{
 if(process.stdin.isTTY&&process.stdout.isTTY)return;
 await assert.rejects(ownerDispatchReviewedVisual({}),/interactive_terminal_required/);
});
