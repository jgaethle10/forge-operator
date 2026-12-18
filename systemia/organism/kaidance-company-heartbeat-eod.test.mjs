import test from 'node:test';
import assert from 'node:assert/strict';
import {planEodClose} from './kaidance-company-heartbeat-eod.mjs';
const p=(now,previousTick=null)=>planEodClose({now,previousTick,enabled:true});
const tick=s=>Math.floor(Date.parse(s)/300000);
test('native cutover never re-nominates already assigned Dec 15 EOD',()=>{assert.equal(p('2026-12-17T07:59:59Z').candidates.length,0);assert.equal(p('2026-12-17T08:00:00Z').candidates[0].report_date,'2026-12-16');});
test('stable key across repeated ticks; exact previous Pacific day',()=>{const a=p('2026-12-17T08:00:00Z').candidates[0],b=p('2026-12-17T12:00:00Z').candidates[0];assert.deepEqual(a,b);assert.equal(a.window_start_utc,'2026-12-16T08:00:00.000Z');assert.equal(a.window_end_utc,'2026-12-17T08:00:00.000Z');assert.equal(a.dispatch_authorized,false);});
test('DST spring and fall close windows are 23 and 25 hours',()=>{for(const [now,h] of [['2027-03-15T07:00:00Z',23],['2027-11-08T08:00:00Z',25]]){const a=p(now).candidates[0];assert.equal((Date.parse(a.window_end_utc)-Date.parse(a.window_start_utc))/3600000,h);}});
test('missed days nominated in order and long backlog held',()=>{const a=p('2026-12-20T08:01:00Z',tick('2026-12-17T20:00:00Z'));assert.deepEqual(a.candidates.map(x=>x.report_date),['2026-12-17','2026-12-18','2026-12-19']);assert.equal(p('2027-01-01T08:00:00Z',tick('2026-12-17T20:00:00Z')).status,'held_backlog_exceeds_bound');});
test('default off and rollback rejected',()=>{assert.equal(planEodClose({}).status,'disabled');assert.throws(()=>p('2026-12-17T08:00:00Z',tick('2026-12-18T08:00:00Z')));});

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {admitEodGoals,runEodAdmissionTick} from './eod-goal-admission.mjs';
import {readGoalState,writeGoalState} from './goal-store.mjs';
async function withGoalDir(fn){
 const dir=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'eod-goal-')));
 try{await fs.chmod(dir,0o700);await fn(dir);}finally{await fs.rm(dir,{recursive:true,force:true});}
}
const now='2026-12-20T08:01:00Z';
test('closed EOD dates enter existing canonical goal store only with bounded capacity',()=>withGoalDir(async dir=>{
 const dates=['2026-12-19','2026-12-16','2026-12-16'];
 const zero=await admitEodGoals({canonicalGoalDir:dir,reportDates:dates,now});
 assert.equal(zero.created,0);assert.equal(zero.deferred,2);assert.deepEqual(await fs.readdir(dir),[]);
 const first=await admitEodGoals({canonicalGoalDir:dir,reportDates:dates,maxNewGoals:1,now});
 assert.equal(first.created,1);assert.equal(first.deferred,1);
 const file=path.join(dir,'evercraft-eod-2026-12-16.goal.json');
 const state=await readGoalState(file);
 assert.equal(state.status,'waiting');assert.equal(state.tasks[0].attempt,0);
 assert.equal(state.tasks[0].human_gate_required,true);assert.deepEqual(state.next_work_keys,[]);
 assert.equal(state.eod_date_binding.window_start_utc,'2026-12-16T08:00:00.000Z');
 assert.equal(state.eod_date_binding.window_end_utc,'2026-12-17T08:00:00.000Z');
 assert.equal(first.publication_authority,false);
 const second=await admitEodGoals({canonicalGoalDir:dir,reportDates:dates,maxNewGoals:1,now});
 assert.equal(second.existing,1);assert.equal(second.created,1);assert.equal(second.deferred,0);
 assert.deepEqual(await readGoalState(file),state);
}));
test('old missed date survives later heartbeat dates; existing revision is never overwritten',()=>withGoalDir(async dir=>{
 const opts={canonicalGoalDir:dir,reportDates:['2026-12-16'],maxNewGoals:1,now};
 await admitEodGoals(opts);
 const file=path.join(dir,'evercraft-eod-2026-12-16.goal.json');
 const state=await readGoalState(file);
 const progressed={...state,revision:state.revision+1,blockers:['fixture review outstanding']};
 await writeGoalState(file,progressed,{expectedRevision:state.revision,now});
 const before=await fs.readFile(file);
 const replay=await admitEodGoals({...opts,now:'2027-01-03T08:01:00Z'});
 assert.equal(replay.existing,1);assert.equal(replay.created,0);assert.deepEqual(await fs.readFile(file),before);
}));
test('invalid calendar dates, pre-cutover and unclosed dates fail before any goal creation',()=>withGoalDir(async dir=>{
 for(const date of ['2026-12-15','2026-12-20','2026-12-99','2026-02-30','../escape']){
  await assert.rejects(admitEodGoals({canonicalGoalDir:dir,reportDates:['2026-12-16',date],maxNewGoals:2,now}));
 }
 assert.deepEqual(await fs.readdir(dir),[]);
}));
test('conflicting existing file is preserved and held, never replaced',()=>withGoalDir(async dir=>{
 const file=path.join(dir,'evercraft-eod-2026-12-16.goal.json');
 await fs.writeFile(file,'{"unrelated":true}',{mode:0o600});
 const result=await admitEodGoals({canonicalGoalDir:dir,reportDates:['2026-12-16'],maxNewGoals:1,now});
 assert.equal(result.held,1);assert.equal(result.created,0);assert.equal(await fs.readFile(file,'utf8'),'{"unrelated":true}');
}));
test('date binding preserves daylight saving close duration',()=>withGoalDir(async dir=>{
 const result=await admitEodGoals({canonicalGoalDir:dir,reportDates:['2027-03-14','2027-11-07'],maxNewGoals:2,now:'2027-11-09T08:00:00Z'});
 assert.equal(result.created,2);
 for(const [date,hours] of [['2027-03-14',23],['2027-11-07',25]]){
  const {eod_date_binding:b}=await readGoalState(path.join(dir,'evercraft-eod-'+date+'.goal.json'));
  assert.equal((Date.parse(b.window_end_utc)-Date.parse(b.window_start_utc))/3600000,hours);
 }
}));

test('committed heartbeat recovers missed dates with bounded capacity across same-tick replay',()=>withGoalDir(async dir=>{
 const goals=path.join(dir,'goals'),out=path.join(dir,'company');
 await fs.mkdir(goals,{mode:0o700});await fs.mkdir(out,{mode:0o700});
 const companyTick=tick(now);
 await fs.writeFile(path.join(out,'state.json'),JSON.stringify({tick:companyTick}),{mode:0o600});
 const opts={enabled:true,canonicalGoalDir:goals,companyOutDir:out,companyTick,maxNewGoals:1,now};
 const a=await runEodAdmissionTick(opts);
 assert.equal(a.status,'reconciled');assert.equal(a.created,1);assert.equal(a.deferred,3);
 const file=path.join(goals,'evercraft-eod-2026-12-16.goal.json'),original=await fs.readFile(file);
 const replay=await runEodAdmissionTick({...opts,companyDuplicate:true});
 assert.equal(replay.status,'duplicate_tick_deferred');assert.equal(replay.created,0);
 const nextNow='2026-12-20T08:06:00Z',nextTick=tick(nextNow);
 await fs.writeFile(path.join(out,'state.json'),JSON.stringify({tick:nextTick}),{mode:0o600});
 const b=await runEodAdmissionTick({...opts,now:nextNow,companyTick:nextTick});
 assert.equal(b.existing,1);assert.equal(b.created,1);assert.equal(b.deferred,2);
 assert.deepEqual(await fs.readFile(file),original);
 assert.equal(b.publication_authority,false);assert.equal(b.workers_dispatched,0);
}));
test('disabled, CI, missing watermark, overlapping roots and excessive backlog remain held or inert',()=>withGoalDir(async dir=>{
 const goals=path.join(dir,'goals'),out=path.join(dir,'company');
 await fs.mkdir(goals,{mode:0o700});await fs.mkdir(out,{mode:0o700});
 const companyTick=tick(now);
 const opts={enabled:true,canonicalGoalDir:goals,companyOutDir:out,companyTick,maxNewGoals:1,now};
 assert.equal((await runEodAdmissionTick({...opts,enabled:false})).status,'not_admitted');
 assert.equal((await runEodAdmissionTick({...opts,githubActions:true})).status,'not_admitted');
 assert.equal((await runEodAdmissionTick(opts)).status,'held_private_binding_or_state');
 await fs.writeFile(path.join(out,'state.json'),JSON.stringify({tick:companyTick}),{mode:0o600});
 assert.equal((await runEodAdmissionTick({...opts,canonicalGoalDir:out})).status,'held_private_binding_or_state');
 assert.equal((await runEodAdmissionTick({...opts,companyTick:companyTick-1})).status,'held_tick_or_capacity');
 const late='2028-01-01T08:00:00Z',lateTick=tick(late);
 await fs.writeFile(path.join(out,'state.json'),JSON.stringify({tick:lateTick}),{mode:0o600});
 assert.equal((await runEodAdmissionTick({...opts,now:late,companyTick:lateTick})).status,'held_backlog_scan_bound');
 assert.deepEqual(await fs.readdir(goals),[]);
}));
