// Optional resident-only bridge. Invoked by the existing company heartbeat CLI.
// No timer, network listener, public projection, or automatic database creation.
import {lstatSync,realpathSync} from 'node:fs';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {openPilot} from './living-world-pilot-store.mjs';
export function advanceFromCompanyHeartbeat(result,{enabled=false,scenario='fictional',githubActions=false,home=homedir(),uid=process.getuid?.()}={}){
 const hold=reason=>({status:'held',reason,advanced:false});
 if(!enabled)return {status:'disabled',advanced:false};
 if(!['fictional','earth'].includes(scenario))return hold('invalid_scenario');
 if(githubActions||uid===0||uid===undefined)return hold('owned_nonroot_resident_required');
 if(!result||!Number.isSafeInteger(result.tick)||result.tick<0||
    !((result.executed===true&&result.duplicate===false)||(result.executed===false&&result.duplicate===true&&result.reason==='heartbeat_tick_already_recorded')))
   return hold('company_slot_not_recorded');
 // A duplicate company result may retry a slot after an interrupted bridge.
 // SQLite stores the slot and world update together; retries cannot double tick.
 const dir=join(resolve(home),'.local/state/evercraft/founders-arena-pilot');
 const file=join(dir,scenario==='earth'?'earth-pilot.db':'pilot.db');
 let store;
 try{
  const d=lstatSync(dir),f=lstatSync(file);
  if(!d.isDirectory()||d.isSymbolicLink()||d.uid!==uid||(d.mode&0o077)||realpathSync(dir)!==dir||
     !f.isFile()||f.isSymbolicLink()||f.uid!==uid||(f.mode&0o077))return hold('unsafe_pilot_state');
  store=openPilot(file,{scenario});
  const outcome=store.advanceAdmittedSlot(result.tick);
  return {status:outcome.duplicate?'duplicate_slot':'advanced',advanced:!outcome.duplicate,scenario,company_slot:result.tick,world_tick:outcome.tick,world_revision:outcome.revision};
 }catch(e){return hold(e?.code==='ENOENT'?'pilot_not_initialized':'pilot_advance_failed')}
 finally{store?.close()}
}
