#!/usr/bin/env node
// Private owner CLI. Use a dedicated, owner-only directory; never a public root.
import {mkdirSync,lstatSync,realpathSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {openPilot} from './living-world-pilot-store.mjs';
import {loadRegionalEvidence} from './regional-evidence.mjs';
import {startLivingWorldPilot} from './living-world-pilot-http.mjs';
const [rawAction,dirArg,value]=process.argv.slice(2);
const earth=rawAction?.startsWith('earth-');const action=earth?rawAction.slice(6):rawAction;
if(!['serve','invite','revoke','inspect'].includes(action)||!dirArg)throw Error('usage: [earth-]serve|invite|revoke|inspect PRIVATE_DIR [port|actor]');
const dir=resolve(dirArg);
if(!dir.startsWith(resolve(process.env.HOME||'/nonexistent')+'/')||dir.split('/').includes('public'))throw Error('private_home_directory_required');
mkdirSync(dir,{recursive:true,mode:0o700});
const st=lstatSync(dir);
if(!st.isDirectory()||st.isSymbolicLink()||realpathSync(dir)!==dir||(process.getuid&&st.uid!==process.getuid())||(st.mode&0o077))throw Error('private_directory_required');
const store=openPilot(join(dir,earth?'earth-pilot.db':'pilot.db'),{scenario:earth?'earth':'fictional'});
if(action==='serve'){
 try{const port=value===undefined?(earth?8799:8798):Number(value);let regionalEvidence=null;if(process.env.SYSTEMIA_FOUNDERS_ARENA_REGIONAL_EVIDENCE){try{regionalEvidence=await loadRegionalEvidence(process.env.SYSTEMIA_FOUNDERS_ARENA_REGIONAL_EVIDENCE)}catch(e){console.error(JSON.stringify({regionalTerrain:'held',reason:e.message}))}}const server=await startLivingWorldPilot(store,{port,regionalEvidence});console.log(JSON.stringify({origin:server.origin,mode:'private_loopback_only',automatic_clock:false}));
 let closing=false;const stop=async()=>{if(closing)return;closing=true;await server.close();store.close()};process.once('SIGINT',stop);process.once('SIGTERM',stop);
 }catch(e){store.close();throw e}
}else{try{
 if(action==='invite')console.log(JSON.stringify(store.issueInvite())); // One-time secret; private terminal only.
 else if(action==='revoke')console.log(JSON.stringify({revoked:store.revoke(value)}));
 else console.log(JSON.stringify(store.inspect()));
}finally{store.close()}}
