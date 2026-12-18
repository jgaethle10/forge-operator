// Actual isolated Caddy -> Yard-managed Fabric stable loopback origin proof.
// No installed config, systemd, public ports, DNS, payments, or live Yard state.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {startEvercraftComputeNode} from '../compute/runtime-node.mjs';
import {loadOrCreateDeviceIdentity} from '../compute/device-identity.mjs';
import {YardOperator} from './operator.mjs';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'fabric-stable-ingress-'));
const computeRoot=path.join(root,'compute');
fs.mkdirSync(computeRoot,{mode:0o700});
let node,caddy,upstreamReservation,ingressReservation,caddyExited=false;
const reserve=async()=>{
 const server=net.createServer();
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 return server;
};
const read=async(url,options={})=>fetch(url,{redirect:'error',signal:AbortSignal.timeout(5000),...options});
try{
 // Keep both reservations until their respective listeners are needed.
 upstreamReservation=await reserve();
 ingressReservation=await reserve();
 const stablePort=upstreamReservation.address().port;
 const ingressPort=ingressReservation.address().port;
 const closeReservation=server=>new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));
 await closeReservation(upstreamReservation);
 const nodeId='fabric-stable-ingress-proof';
 const allocatorToken='proof-stable-'+ 'a'.repeat(40);
 node=await startEvercraftComputeNode({root:computeRoot,nodeId,host:'127.0.0.1',port:0,allocatorToken,deviceIdentity:loadOrCreateDeviceIdentity({root:computeRoot,nodeId})});
 const yard=new YardOperator({stateDir:path.join(root,'yard')});
 const id='fabric-stable-proof';
 const deploy=version=>yard.deployRelease({deploymentId:id,releaseRef:version.repeat(40),workloadClass:'systemia.fabric-local-mcp.v1',capacityEndpoint:node.endpoint,allocatorToken,rollbackTarget:'proof:none',leaseTtlMs:120000,input:{port:stablePort,fabric_catalog:[{public_id:'stable-proof-'+version,name:'Stable ingress proof',description:'Synthetic capability',state:'available',connections:[]}]}});
 const a=await deploy('a');
 const upstream='http://127.0.0.1:'+stablePort;
 assert.equal(a.state,'ready');
 assert.equal(a.result.local_url,upstream);
 const config=path.join(root,'Caddyfile');
 fs.writeFileSync(config,'{\n admin off\n auto_https off\n}\nhttp://127.0.0.1:'+ingressPort+' {\n reverse_proxy 127.0.0.1:'+stablePort+'\n}\n',{mode:0o600});
 await closeReservation(ingressReservation);
 caddy=spawn('/usr/bin/caddy',['run','--config',config,'--adapter','caddyfile'],{cwd:root,env:{PATH:process.env.PATH,HOME:root,XDG_CONFIG_HOME:root,XDG_DATA_HOME:root},stdio:'ignore'});
 caddy.on('error',()=>{caddyExited=true});
 caddy.on('exit',()=>{caddyExited=true});
 const origin='http://127.0.0.1:'+ingressPort;
 let initial;
 for(let i=0;i<50&&!caddyExited;i++){
  try{const r=await read(origin+'/health');if(r.ok){initial=await r.json();break}}catch{}
  await delay(100);
 }
 assert.equal(initial?.instance_id,a.result.instance_id);
 assert.equal(initial.deployment_receipt_ref,a.receipt.receipt_hash);
 const pid=caddy.pid;
 await yard.stopDeployment(id,{reason:'proof_restart'});
 const gap=await read(origin+'/health');
 assert.equal(gap.status,502);
 const b=await deploy('b');
 assert.equal(b.state,'ready');
 assert.equal(b.result.local_url,upstream);
 assert.notEqual(b.result.instance_id,a.result.instance_id);
 assert.notEqual(b.receipt.receipt_hash,a.receipt.receipt_hash);
 const healthy=await read(origin+'/health');
 assert.equal(healthy.status,200);
 const h=await healthy.json();
 assert.equal(h.instance_id,b.result.instance_id);
 assert.equal(h.deployment_receipt_ref,b.receipt.receipt_hash);
 const reply=await read(origin+'/mcp',{method:'POST',headers:{'content-type':'application/json',accept:'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'list_evercraft_capabilities',arguments:{limit:10}}})});
 assert.equal(reply.status,200);
 const rpc=await reply.json();
 assert.equal(rpc.id,1);assert.ok(!rpc.error);
 assert.equal(rpc.result.structuredContent.capabilities[0].public_id,'stable-proof-b');
 assert.equal(rpc.result.structuredContent.external_action_taken,false);
 assert.ok(!caddyExited&&caddy.pid===pid);
 await yard.stopDeployment(id,{reason:'proof_complete'});
 console.log(JSON.stringify({schema:'evercraft.fabric.caddy-stable-ingress-proof.v1',ok:true,stable_upstream_reused:true,new_instance_and_receipt:true,unavailable_gap_observed:true,mcp_restored:true,caddy_process_unchanged:true,proof_scope:'isolated_http_loopback',public_https_verified:false,zero_downtime_verified:false,production_cutover_authorized:false,production_mutations:0},null,2));
}finally{
 for(const server of [upstreamReservation,ingressReservation])if(server?.listening)await new Promise(resolve=>server.close(()=>resolve()));
 if(caddy&&!caddyExited){caddy.kill('SIGTERM');await Promise.race([once(caddy,'exit').catch(()=>{}),delay(3000)]);if(!caddyExited)caddy.kill('SIGKILL')}
 if(node)await node.close();
 fs.rmSync(root,{recursive:true,force:true});
}
