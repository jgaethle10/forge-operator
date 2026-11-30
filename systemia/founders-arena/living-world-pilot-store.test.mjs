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
