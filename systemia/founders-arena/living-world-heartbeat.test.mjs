import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync,existsSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openPilot} from './living-world-pilot-store.mjs';
import {advanceFromCompanyHeartbeat as advance} from './living-world-heartbeat.mjs';
test('heartbeat is disabled by default; CI and unrecorded slots denied',()=>{
 assert.equal(advance({tick:1,executed:true,duplicate:false}).status,'disabled');
 assert.equal(advance({tick:1,executed:true,duplicate:false},{enabled:true,githubActions:true}).status,'held');
 assert.equal(advance({tick:1,executed:false,duplicate:false},{enabled:true}).advanced,false);
});
test('recorded slot advances exactly once; no automatic initialization or catchup',t=>{
 if(process.getuid?.()===0)return t.skip('resident bridge requires non-root');
 const home=realpathSync(mkdtempSync(join(tmpdir(),'arena-pulse-')));
 t.after(()=>rmSync(home,{recursive:true,force:true}));
 const opts={enabled:true,home};
 const dir=join(home,'.local/state/evercraft/founders-arena-pilot');
 const file=join(dir,'pilot.db');
 const result={tick:42,executed:true,duplicate:false};
 assert.equal(advance(result,opts).reason,'pilot_not_initialized');
 assert.equal(existsSync(file),false);
 mkdirSync(dir,{recursive:true,mode:0o700});
 const s=openPilot(file);s.close();
 assert.equal(advance(result,opts).world_tick,1);
 const retry={tick:42,executed:false,duplicate:true,reason:'heartbeat_tick_already_recorded'};
 assert.equal(advance(retry,opts).status,'duplicate_slot');
 assert.equal(advance({...result,tick:45},opts).world_tick,2);
 assert.equal(advance({...retry,tick:44},opts).status,'duplicate_slot');
});

test('explicit Earth scenario advances only its existing save, with no implicit database creation',t=>{
 if(process.getuid?.()===0)return t.skip('resident bridge requires non-root');
 const home=realpathSync(mkdtempSync(join(tmpdir(),'arena-earth-pulse-')));
 t.after(()=>rmSync(home,{recursive:true,force:true}));
 const dir=join(home,'.local/state/evercraft/founders-arena-pilot'),file=join(dir,'earth-pilot.db'),fiction=join(dir,'pilot.db');
 mkdirSync(dir,{recursive:true,mode:0o700});
 const opts={enabled:true,home,scenario:'earth'},result={tick:100,executed:true,duplicate:false};
 assert.equal(advance(result,opts).reason,'pilot_not_initialized');
 assert.equal(existsSync(file),false);
 assert.equal(advance(result,{...opts,scenario:'unknown'}).reason,'invalid_scenario');
 let s=openPilot(file,{scenario:'earth'});s.close();
 s=openPilot(fiction);s.close();
 const out=advance(result,opts);assert.equal(out.world_tick,1);assert.equal(out.scenario,'earth');
 assert.equal(advance(result,opts).status,'duplicate_slot');
 s=openPilot(fiction);assert.equal(s.inspect().tick,0);s.close();
 s=openPilot(file,{scenario:'earth'});assert.equal(s.inspect().tick,1);s.close();
});
