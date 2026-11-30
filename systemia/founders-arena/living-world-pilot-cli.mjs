#!/usr/bin/env node
// Private owner CLI. Use a dedicated, owner-only directory; never a public root.
import {mkdirSync,lstatSync,realpathSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {openPilot} from './living-world-pilot-store.mjs';
import {startLivingWorldPilot} from './living-world-pilot-http.mjs';
const [action,dirArg,value]=process.argv.slice(2);
if(!['serve','invite','revoke','inspect'].includes(action)||!dirArg)throw Error('usage: serve|invite|revoke|inspect PRIVATE_DIR [port|actor]');
const dir=resolve(dirArg);
if(!dir.startsWith(resolve(process.env.HOME||'/nonexistent')+'/')||dir.split('/').includes('public'))throw Error('private_home_directory_required');
mkdirSync(dir,{recursive:true,mode:0o700});
const st=lstatSync(dir);
if(!st.isDirectory()||st.isSymbolicLink()||realpathSync(dir)!==dir||(process.getuid&&st.uid!==process.getuid())||(st.mode&0o077))throw Error('private_directory_required');
const store=openPilot(join(dir,'pilot.db'));
if(action==='serve'){
 try{const port=value===undefined?8798:Number(value);const server=await startLivingWorldPilot(store,{port});console.log(JSON.stringify({origin:server.origin,mode:'private_loopback_only',automatic_clock:false}));
 let closing=false;const stop=async()=>{if(closing)return;closing=true;await server.close();store.close()};process.once('SIGINT',stop);process.once('SIGTERM',stop);
 }catch(e){store.close();throw e}
}else{try{
 if(action==='invite')console.log(JSON.stringify(store.issueInvite())); // One-time secret; private terminal only.
 else if(action==='revoke')console.log(JSON.stringify({revoked:store.revoke(value)}));
 else console.log(JSON.stringify(store.inspect()));
}finally{store.close()}}
