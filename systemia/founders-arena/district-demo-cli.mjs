#!/usr/bin/env node
// Explicit, disposable owner demo. Never attaches to the company heartbeat or live database.
import {mkdirSync,realpathSync} from 'node:fs';
import {resolve,dirname,join,sep} from 'node:path';
import {homedir} from 'node:os';
import {createInterface} from 'node:readline';
import {openPilot} from './living-world-pilot-store.mjs';
import {startLivingWorldPilot} from './living-world-pilot-http.mjs';
import {seedDistrictDemo} from './district-demo-seed.mjs';
const [arg]=process.argv.slice(2);
if(!arg||process.argv.length!==3||process.getuid?.()===0)throw Error('usage: district-demo-cli.mjs NEW_PRIVATE_HOME_DIRECTORY');
const dir=resolve(arg);
if(!dir.startsWith(resolve(homedir())+sep)||dir.split(sep).includes('public')||realpathSync(dirname(dir))!==dirname(dir))throw Error('private_demo_path_required');
mkdirSync(dir,{mode:0o700});
const store=openPilot(join(dir,'district-demo.db'),{scenario:'earth'});
let server,rl;
try{
 const {invite,focus,tick}=seedDistrictDemo(store);
 server=await startLivingWorldPilot(store);
 console.log(JSON.stringify({url:server.origin+'/'+focus+'&view=settlement',inviteToken:invite.token,demo:true,productionModified:false,clock:'manual demo only',tick},null,2));
 console.log('Private disposable demo. Paste invite into browser. Type tick here to advance one demo tick; quit to stop.');
 let slot=tick,closing=false;
 rl=createInterface({input:process.stdin,output:process.stdout});
 const stop=async()=>{if(closing)return;closing=true;rl.close();await server.close();store.close()};
 rl.on('line',line=>{if(closing)return;if(line.trim()==='quit'){void stop();return}if(line.trim()==='tick'){console.log(JSON.stringify(store.advanceAdmittedSlot(++slot)))}else console.log('Commands: tick, quit')});
 rl.on('close',()=>void stop());process.once('SIGINT',stop);process.once('SIGTERM',stop);
}catch(e){rl?.close();if(server)await server.close();store.close();throw e}
