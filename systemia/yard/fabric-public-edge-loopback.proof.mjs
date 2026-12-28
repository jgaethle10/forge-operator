// Isolated proof: existing Yard broker -> existing Compute edge -> universal Fabric.
// Never targets the resident Yard inventory, real Caddy, DNS or payment endpoints.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {startEvercraftComputeNode} from '../compute/runtime-node.mjs';
import {loadOrCreateDeviceIdentity} from '../compute/device-identity.mjs';
import {YardOperator} from './operator.mjs';
import {YardPublicRouteBroker} from './public-route-broker.mjs';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'fabric-route-proof-'));
const computeRoot=path.join(root,'compute');
fs.mkdirSync(computeRoot,{recursive:true,mode:0o700});
const nodeId='fabric-route-proof-node';
const allocatorToken='proof-fabric-'+ 'a'.repeat(40);
const releaseRef='b'.repeat(40); // synthetic source identity, not a production attestation
let node,yard,broker,binding;
const get=async url=>{
 const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(10000)});
 assert.equal(r.status,200);
 return r.json();
};
try{
 node=await startEvercraftComputeNode({
  root:computeRoot,nodeId,host:'127.0.0.1',port:0,allocatorToken,
  deviceIdentity:loadOrCreateDeviceIdentity({root:computeRoot,nodeId}),
 });
 yard=new YardOperator({stateDir:path.join(root,'yard')});
 const common={releaseRef,capacityEndpoint:node.endpoint,allocatorToken,rollbackTarget:'proof:none',leaseTtlMs:120000};
 const edge=await yard.deployRelease({...common,deploymentId:'fabric-edge-proof',workloadClass:'systemia.public-edge.v1',input:{mode:'proof_loopback',control_host:'127.0.0.1',control_port:0}});
 assert.equal(edge.state,'ready');
 assert.equal(edge.result.public_route_provider,true);
 const edgeHealth=await get(edge.result.local_url+'/health');
 assert.equal(edgeHealth.public_https,false);
 assert.equal(edgeHealth.instance_id,edge.result.instance_id);
 assert.equal(edgeHealth.deployment_receipt_ref,edge.receipt.receipt_hash);
 const fabric=await yard.deployRelease({...common,deploymentId:'universal-fabric-proof',workloadClass:'systemia.fabric-local-mcp.v1',input:{port:0,fabric_catalog:[{public_id:'edge-proof-v1',name:'Edge Proof',description:'Synthetic catalog for isolated route verification.',state:'available',connections:[]}]}});
 assert.equal(fabric.state,'ready');
 const before=await yard.verifyRoute('universal-fabric-proof');
 assert.equal(before.state,'public_route_unbound');
 assert.equal(before.local_health_ok,true);
 broker=new YardPublicRouteBroker({yard,providerClient:yard.publicRouteProviderClient('fabric-edge-proof'),allowLoopbackProof:true});
 binding=await broker.bindDeployment('universal-fabric-proof',{requestedHostname:'fabric-proof',ttlMs:120000});
 assert.equal(binding.route_scope,'loopback_proof');
 assert.equal(binding.route_verified,false);
 assert.equal(binding.instance_id,fabric.result.instance_id);
 assert.equal(binding.deployment_receipt_hash,fabric.receipt.receipt_hash);
 assert.equal(new URL(binding.origin).hostname,'127.0.0.1');
 const routed=await get(binding.origin+'/health');
 assert.equal(routed.service,'evercraft-fabric-local');
 assert.equal(routed.instance_id,fabric.result.instance_id);
 assert.equal(routed.deployment_receipt_ref,fabric.receipt.receipt_hash);
 const rpc=async(id,method,params)=>{
  const r=await fetch(binding.origin+'/mcp',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{'content-type':'application/json',accept:'application/json'},body:JSON.stringify({jsonrpc:'2.0',id,method,params})});
  assert.equal(r.status,200);const body=await r.json();assert.equal(body.id,id);assert.ok(!body.error);return body.result;
 };
 const init=await rpc(1,'initialize',{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'fabric-edge-proof',version:'1'}});
 assert.equal(init.serverInfo.name,'evercraft-fabric');
 const list=await rpc(2,'tools/call',{name:'list_evercraft_capabilities',arguments:{limit:10}});
 assert.equal(list.structuredContent.total,1);
 assert.equal(list.structuredContent.capabilities[0].public_id,'edge-proof-v1');
 assert.equal(list.structuredContent.transactional,false);
 assert.equal(list.structuredContent.external_action_taken,false);
 const renewal=await broker.renewBinding(binding,{ttlMs:120000});
 assert.equal(renewal.origin_changed,false);
 assert.equal(renewal.route_health_reverified,true);
 assert.equal(renewal.route_verified,false);
 assert.equal((await get(edge.result.local_url+'/health')).active_routes,1);
 // Stop and replace the exact logical deployment. The previous lease is still
 // held deliberately to exercise stale-incarnation rejection.
 const oldBinding=binding;
 await yard.stopDeployment('universal-fabric-proof',{reason:'proof_replace'});
 const replacement=await yard.deployRelease({...common,deploymentId:'universal-fabric-proof',workloadClass:'systemia.fabric-local-mcp.v1',input:{port:0,fabric_catalog:[{public_id:'edge-proof-v2',name:'Replacement Proof',description:'Synthetic replacement catalog.',state:'available',connections:[]}]}});
 assert.equal(replacement.state,'ready');
 assert.notEqual(replacement.result.instance_id,fabric.result.instance_id);
 assert.notEqual(replacement.receipt.receipt_hash,fabric.receipt.receipt_hash);
 await assert.rejects(()=>broker.renewBinding(oldBinding,{ttlMs:120000}),/public_route_renewal_stale_binding/);
 const retired=await broker.releaseBinding(oldBinding,{reason:'proof_rebind'});
 assert.equal(retired.released,true);
 binding=null;
 assert.equal((await get(edge.result.local_url+'/health')).active_routes,0);
 binding=await broker.bindDeployment('universal-fabric-proof',{requestedHostname:'fabric-proof',ttlMs:120000});
 assert.equal(binding.instance_id,replacement.result.instance_id);
 assert.equal(binding.deployment_receipt_hash,replacement.receipt.receipt_hash);
 assert.notEqual(binding.route_lease_id,oldBinding.route_lease_id);
 const reboundHealth=await get(binding.origin+'/health');
 assert.equal(reboundHealth.instance_id,replacement.result.instance_id);
 assert.equal(reboundHealth.deployment_receipt_ref,replacement.receipt.receipt_hash);
 const replacementCatalog=await rpc(3,'tools/call',{name:'list_evercraft_capabilities',arguments:{limit:10}});
 assert.equal(replacementCatalog.structuredContent.total,1);
 assert.equal(replacementCatalog.structuredContent.capabilities[0].public_id,'edge-proof-v2');
 assert.equal(replacementCatalog.structuredContent.external_action_taken,false);
 assert.equal((await broker.renewBinding(binding,{ttlMs:120000})).route_health_reverified,true);
 const released=await broker.releaseBinding(binding,{reason:'proof_complete'});
 assert.equal(released.released,true);
 binding=null;
 assert.equal((await get(edge.result.local_url+'/health')).active_routes,0);
 await yard.stopDeployment('universal-fabric-proof',{reason:'proof_complete'});
 await yard.stopDeployment('fabric-edge-proof',{reason:'proof_complete'});
 console.log(JSON.stringify({schema:'evercraft.fabric.yard-edge-loopback-proof.v1',ok:true,route_lease_bound:true,receipt_match:true,mcp_roundtrip:true,lease_renewed:true,lease_released:true,replacement_identity_verified:true,stale_renewal_rejected:true,replacement_mcp_verified:true,replacement_lease_renewed:true,upstream_port_changed:replacement.result.local_url!==fabric.result.local_url,proof_scope:'loopback_only',public_https_verified:false,production_cutover_authorized:false,production_mutations:0},null,2));
}finally{
 if(binding&&broker)try{await broker.releaseBinding(binding,{reason:'proof_cleanup'});}catch{}
 if(node)await node.close();
 fs.rmSync(root,{recursive:true,force:true});
}
