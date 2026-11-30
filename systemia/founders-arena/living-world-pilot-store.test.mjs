import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openPilot} from './living-world-pilot-store.mjs';
function fixture(t){const d=mkdtempSync(join(tmpdir(),'living-world-'));const path=join(d,'pilot.db');t.after(()=>rmSync(d,{recursive:true,force:true}));return path}
test('invites authenticate; stale join fails without consuming invite; duplicate safe',t=>{
 const path=fixture(t),a=openPilot(path);t.after(()=>a.close());const p=a.issueInvite(),q=a.issueInvite();
 assert.equal(statSync(path).mode&0o777,0o600);
 assert.throws(()=>a.command('0'.repeat(64),'x',{type:'join',name:'Fake',expectedRevision:0}),/unauthorized/);
 const join={type:'join',name:'Alpha',expectedRevision:0};
 assert.equal(a.command(p.token,'join',join).revision,1);
 assert.equal(a.command(p.token,'join',join).duplicate,true);
 assert.throws(()=>a.command(p.token,'join',{...join,name:'Changed'}),/request_id_conflict/);
 assert.throws(()=>a.command(q.token,'join',{type:'join',name:'Beta',expectedRevision:0}),/revision_conflict/);
 assert.equal(a.command(q.token,'join',{type:'join',name:'Beta',expectedRevision:1}).revision,2);
 assert.equal(a.inspect().civilizations.length,2);
 assert.throws(()=>a.command(p.token,'clock',{type:'advance',expectedRevision:2}),/player_command_denied/);
 assert.ok(!JSON.stringify(a.inspect()).includes(p.actor));
});
test('restart, separate connection, duplicate tick and revocation',t=>{
 const path=fixture(t);let a=openPilot(path);const p=a.issueInvite();
 a.command(p.token,'join',{type:'join',name:'Alpha',expectedRevision:0});
 a.advanceAdmittedSlot(100);const snapshot=a.inspect();a.close();
 a=openPilot(path);const b=openPilot(path);t.after(()=>{b.close();a.close()});
 assert.deepEqual(a.inspect(),snapshot);
 assert.equal(b.advanceAdmittedSlot(100).duplicate,true);
 assert.equal(b.advanceAdmittedSlot(99).duplicate,true);
 assert.equal(a.advanceAdmittedSlot(102).tick,2);
 assert.equal(b.advanceAdmittedSlot(102).duplicate,true);
 assert.equal(b.player(p.token).tick,2);
 assert.equal(a.revoke(p.actor),true);
 assert.throws(()=>b.player(p.token),/unauthorized/);
 assert.equal(b.inspect().civilizations.length,1);
});

test('delegation persists, duplicate slot does not act twice, revocation cancels authority',t=>{
 const path=fixture(t);let a=openPilot(path);const p=a.issueInvite();
 a.command(p.token,'join',{type:'join',name:'Alpha',expectedRevision:0});
 for(let i=1;i<=4;i++)a.advanceAdmittedSlot(i);
 a.command(p.token,'delegate',{type:'governor',mode:'growth',duration:12,expectedRevision:5});
 a.close();a=openPilot(path);t.after(()=>a.close());
 assert.equal(a.player(p.token).civilization.governor.mode,'growth');
 a.advanceAdmittedSlot(5);const before=a.inspect();
 assert.equal(before.tiles.filter(t=>t.owner==='Alpha').length,2);
 assert.equal(a.advanceAdmittedSlot(5).duplicate,true);assert.deepEqual(a.inspect(),before);
 assert.equal(a.revoke(p.actor),true);
 a.advanceAdmittedSlot(6);
 assert.equal(a.inspect().tiles.filter(t=>t.owner==='Alpha').length,2);
 assert.throws(()=>a.player(p.token),/unauthorized/);
});

test('two connections settle a listing once, survive restart and withdraw revoked offers',t=>{
 const path=fixture(t);let a=openPilot(path);let b=openPilot(path);
 const p=a.issueInvite(),q=a.issueInvite();
 a.command(p.token,'join',{type:'join',name:'Alpha',expectedRevision:0});
 b.command(q.token,'join',{type:'join',name:'Beta',expectedRevision:1});
 a.command(p.token,'list',{type:'offer',goods:'food',quantity:3,price:4,expectedRevision:2});
 const id=b.inspect().offers[0].id;
 const buy={type:'buy',offerId:id,expectedRevision:3};
 assert.equal(b.command(q.token,'buy',buy).revision,4);
 assert.equal(a.command(q.token,'buy',buy).duplicate,true);
 assert.equal(a.player(p.token).civilization.gold,9);
 assert.equal(b.player(q.token).civilization.food,13);
 assert.throws(()=>a.command(q.token,'retry',{...buy,expectedRevision:4}),/offer_unavailable/);
 a.close();b.close();a=openPilot(path);b=openPilot(path);t.after(()=>{b.close();a.close()});
 assert.equal(a.player(p.token).civilization.food,7);
 assert.equal(b.inspect().offers.length,0);
 a.command(p.token,'next',{type:'offer',goods:'food',quantity:1,price:1,expectedRevision:4});
 assert.equal(b.inspect().offers.length,1);
 assert.equal(a.revoke(p.actor),true);assert.equal(b.inspect().offers.length,0);
});

test('freight survives database restart and repeated purchase or clock slot cannot duplicate cargo',t=>{
 const path=fixture(t);let a=openPilot(path);const p=a.issueInvite(),q=a.issueInvite();
 a.command(p.token,'join',{type:'join',name:'Alpha',expectedRevision:0});
 a.command(q.token,'join',{type:'join',name:'Beta',expectedRevision:1});
 a.command(p.token,'list',{type:'offer',goods:'food',quantity:3,price:4,expectedRevision:2});
 const buy={type:'buy',offerId:a.inspect().offers[0].id,delivery:'freight',expectedRevision:3};
 a.command(q.token,'buy',buy);const snapshot=a.inspect();a.close();a=openPilot(path);t.after(()=>a.close());
 assert.deepEqual(a.inspect(),snapshot);assert.equal(a.command(q.token,'buy',buy).duplicate,true);
 assert.equal(a.inspect().shipments.length,1);assert.equal(a.player(q.token).civilization.food,10);
 a.advanceAdmittedSlot(100);assert.equal(a.inspect().shipments.length,1);
 assert.equal(a.advanceAdmittedSlot(100).duplicate,true);
 a.advanceAdmittedSlot(101);assert.equal(a.inspect().shipments.length,0);
 assert.equal(a.player(q.token).civilization.food,15);
 assert.equal(a.advanceAdmittedSlot(101).duplicate,true);
 assert.equal(a.player(q.token).civilization.food,15);
});

test('Earth save persists selected geography and cannot open as a fictional scenario',t=>{
 const path=fixture(t);let a=openPilot(path,{scenario:'earth'});
 const p=a.issueInvite(),initial=a.inspect();
 assert.equal(initial.geography.id,'earth-coastline-v1');
 a.command(p.token,'found',{type:'join',name:'Cascadia',q:-19,r:5,expectedRevision:0});
 a.advanceAdmittedSlot(100);const saved=a.inspect();a.close();
 assert.throws(()=>openPilot(path),/scenario_mismatch/);
 a=openPilot(path,{scenario:'earth'});t.after(()=>a.close());
 assert.deepEqual(a.inspect(),saved);assert.equal(a.player(p.token).civilization.q,-19);
 assert.equal(a.advanceAdmittedSlot(100).duplicate,true);
});

test('authenticated district placements survive restart and bind idempotent receipts to plot',t=>{
 const path=fixture(t);let s=openPilot(path,{scenario:'earth'});
 t.after(()=>s?.close());
 const p=s.issueInvite();
 const cmd=(id,type,params={})=>s.command(p.token,id,{...params,type,expectedRevision:s.inspect().revision});
 cmd('join','join',{name:'Cascadia',q:-19,r:5});cmd('charter','civic_charter');
 for(let i=0;i<5;i++)s.advanceAdmittedSlot(100+i);
 const build={type:'build',facility:'housing',q:-19,r:5,plot:8,expectedRevision:s.inspect().revision};
 s.command(p.token,'house',build);const saved=s.inspect();s.close();s=null;
 s=openPilot(path,{scenario:'earth'});assert.deepEqual(s.inspect(),saved);
 assert.equal(s.command(p.token,'house',build).duplicate,true);
 assert.throws(()=>s.command(p.token,'house',{...build,plot:7}),/request_id_conflict/);
 assert.equal(s.inspect().tiles.find(t=>t.q===-19&&t.r===5).district.find(a=>a.kind==='housing').plot,8);
});
