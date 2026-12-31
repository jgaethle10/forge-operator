#!/usr/bin/env node
/**
 * Supervises a private Node001 broker as a receipt-bound Yard / Compute
 * workload. Does NOT expose broker routes or authorize real remote devices.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {YardOperator} from './operator.mjs';

const CODE_ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const DEFAULT_ROOT='/var/lib/evercraft/nodeseed';
const DEPLOYMENT='evercraft-remote-broker-resident';
const WORKLOAD='systemia.remote-capacity-broker.v1';
const PORT=8797;
const LEASE_TTL=120000;
const RENEW_INTERVAL=30000;

function readJson(file){return JSON.parse(fs.readFileSync(file,'utf8'));}
function safeJson(file){try{return readJson(file)}catch{return null}}
function atomicJson(file,value){
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  const temp=file+'.'+process.pid+'.tmp';
  fs.writeFileSync(temp,JSON.stringify(value,null,2)+'\n',{mode:0o600});
  fs.renameSync(temp,file);
}
export function loopbackFromReceipt(receipt){
  if(receipt?.schema!=='evercraft.compute.nodeseed-receipt.v1'||
    !/^[a-zA-Z0-9._-]{1,128}$/.test(String(receipt.node_id||''))||
    !/^sha256:[a-f0-9]{64}$/i.test(String(receipt.device_fingerprint||''))){
    throw Error('nodeseed_receipt_identity_invalid');
  }
  let url;
  try{url=new URL(String(receipt.endpoint||''));}catch{throw Error('nodeseed_endpoint_invalid')}
  if(url.protocol!=='http:'||url.username||url.password||url.pathname!=='/'||
     !Number.isInteger(Number(url.port))||Number(url.port)<1||Number(url.port)>65535){
    throw Error('nodeseed_endpoint_invalid');
  }
  // Never send NodeSeed allocator authority to its advertised LAN address.
  return 'http://127.0.0.1:'+url.port;
}
export function verifyCapacity(receipt,capacity){
  if(capacity?.protocol!=='evercraft.capacity.v1'||
     capacity.node_id!==receipt?.node_id||
     capacity.device_fingerprint!==receipt?.device_fingerprint||
     !Array.isArray(capacity.supported_workloads)||
     !capacity.supported_workloads.includes(WORKLOAD)){
    throw Error('live_nodeseed_capacity_identity_or_workload_mismatch');
  }
  return true;
}
export function verifyBrokerHealth(health,record){
  if(health?.ok!==true||health.service!=='remote-capacity-broker'||
     health.runtime!=='Evercraft Compute'||
     health.instance_id!==record?.result?.instance_id||
     health.deployment_receipt_bound!==true||
     health.deployment_receipt_ref!==record?.receipt?.receipt_hash||
     health.secure_envelope_schema!=='evercraft.secure-envelope.v1'){
    throw Error('resident_broker_health_identity_or_receipt_mismatch');
  }
  return true;
}
function sourceDigest(){
  const inputs=[
    path.join(CODE_ROOT,'systemia/compute/runtime-node.mjs'),
    path.join(CODE_ROOT,'systemia/network/outbound-capacity-broker.mjs'),
    path.join(CODE_ROOT,'systemia/yard/operator.mjs'),
    fileURLToPath(import.meta.url),
  ];
  const h=crypto.createHash('sha256');
  for(const f of inputs){
    h.update(path.relative(CODE_ROOT,f));h.update('\0');
    h.update(fs.readFileSync(f));h.update('\0');
  }
  return 'sha256:'+h.digest('hex');
}
async function getJson(url){
  const response=await fetch(url,{
    headers:{accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(4000),
  });
  if(!response.ok)throw Error('local_http_'+response.status);
  return response.json();
}

// Cold startup must never silently import old device authority or pending work.
export function assertFreshBrokerTrustState(stateRoot){
  try {
    const rootStat=fs.lstatSync(stateRoot);
    if(!rootStat.isDirectory()||rootStat.isSymbolicLink())
      throw Error('resident_broker_trust_state_unsafe');
  }catch(error){
    if(error?.code==='ENOENT')return true;
    throw error;
  }
  for(const [filename,schema,key] of [
    ['device-authorizations.json','evercraft.remote-capacity.device-authorizations.v1','decisions'],
    ['control-grants.json','evercraft.remote-capacity.control-grants.v1','grants'],
    ['pending-enrollments.json','evercraft.remote-capacity.pending-enrollments.v1','requests'],
  ]){
    const file=path.join(stateRoot,filename);
    let stat;
    try{stat=fs.lstatSync(file);}catch(error){
      if(error?.code==='ENOENT')continue;
      throw Error('resident_broker_trust_state_unsafe');
    }
    if(!stat.isFile()||stat.isSymbolicLink()||stat.size>4*1024*1024)
      throw Error('resident_broker_trust_state_unsafe');
    let data;
    try{data=readJson(file);}catch{throw Error('resident_broker_trust_state_unsafe');}
    const entries=data?.[key];
    if(data?.schema!==schema||!entries||typeof entries!=='object'||Array.isArray(entries))
      throw Error('resident_broker_trust_state_unsafe');
    if(Object.keys(entries).length)
      throw Error('resident_broker_historical_trust_requires_manual_cutover');
  }
  return true;
}

// Route binding belongs to the same Yard instance that renews the lease.
export function approvedResidentOrigin(origin='',approvalRef=''){
  if(!origin&&!approvalRef)return null;
  if(!origin||!String(approvalRef).trim())throw Error('resident_route_explicit_approval_required');
  const u=new URL(origin);
  if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)
    throw Error('resident_route_https_origin_required');
  return u.origin;
}
export async function refreshResidentRoute({yard,record,origin,fetchHealth=getJson}){
  if(!origin)return {public_https_verified:false,public_route_state:'not_requested'};
  if(typeof yard.withdrawBrokerPublicRoute!=='function')
    throw Error('resident_route_hold_contract_required');
  try{
    verifyBrokerHealth(await fetchHealth(origin+'/v1/remote/health'),record);
    const receipt=await yard.verifyPublicRoute(DEPLOYMENT,{origin,allowLoopbackProof:false});
    if(receipt.verified!==true||receipt.scope!=='public_https'||receipt.origin!==origin||
       receipt.instance_id!==record.result.instance_id||
       receipt.deployment_receipt_hash!==record.receipt.receipt_hash)
      throw Error('resident_route_receipt_mismatch');
    return {public_https_verified:true,public_route_state:'verified'};
  }catch{
    // External ingress failure is not a reason to stop a healthy local broker.
    // A failed observation never constitutes remote admission.
    await yard.withdrawBrokerPublicRoute(DEPLOYMENT);
    return {public_https_verified:false,public_route_state:'hold'};
  }
}

export async function startPrivateBroker({
  root=DEFAULT_ROOT,
  allocatorToken=process.env.EVERCRAFT_ALLOCATOR_TOKEN||'',
  port=PORT,
  requirePhysical=true,
  releaseRef=null,
  publicOrigin='',
  routeApprovalRef='',
}={}){
  const origin=approvedResidentOrigin(publicOrigin,routeApprovalRef);
  const nodeRoot=path.resolve(root);
  if(requirePhysical&&nodeRoot!==DEFAULT_ROOT)throw Error('physical_nodeseed_root_required');
  if(!allocatorToken)throw Error('existing_nodeseed_allocator_authority_required');
  if(!Number.isInteger(port)||port<0||port>65535||(requirePhysical&&port!==PORT)){
    throw Error('resident_broker_port_invalid');
  }
  const receipt=readJson(path.join(nodeRoot,'nodeseed-receipt.json'));
  const endpoint=loopbackFromReceipt(receipt);
  const capacity=await getJson(endpoint+'/v1/capacity');
  verifyCapacity(receipt,capacity);
  const privateRoot=path.join(nodeRoot,'remote-broker-resident');
  const yard=new YardOperator({stateDir:path.join(privateRoot,'yard')});
  const existing=yard.deploymentStatus(DEPLOYMENT);
  let record=null;
  let mode='deployed';
  if(existing?.state==='ready'){
    let health=null;
    try{
      const url='http://127.0.0.1:'+port+'/v1/remote/health';
      health=await getJson(url);
    }catch{}
    if(!health){
      // A ready Yard record with no matching live broker is a COLD RECOVERY.
      // Never replace its instance ID or silently inherit device trust.
      // A separate operator-approved cutover must establish a new Yard
      // deployment receipt and re-attest the remote devices.
      throw Error('resident_broker_cold_recovery_requires_manual_cutover');
    }
    // A different live process on the reserved port is never adopted.
    verifyBrokerHealth(health,existing);
    const renewed=await yard.renewDeploymentLease(DEPLOYMENT,{ttlMs:LEASE_TTL});
    if(renewed.ok!==true)throw Error('resident_broker_resume_lease_failed');
    record=existing;
    mode='resumed';
  }
  if(!record){
    assertFreshBrokerTrustState(path.join(privateRoot,'broker'));
    record=await yard.deployRelease({
      deploymentId:DEPLOYMENT,
      releaseRef:releaseRef||sourceDigest(),
      workloadClass:WORKLOAD,
      capacityEndpoint:endpoint,
      allocatorToken,
      input:{
        state_root:path.join(privateRoot,'broker'),
        port,authorized_devices:{},
      },
      rollbackTarget:'stop_private_broker_without_public_route',
      leaseTtlMs:LEASE_TTL,
    });
  }
  const localUrl=record.result?.local_url;
  if(!localUrl||new URL(localUrl).hostname!=='127.0.0.1'){
    throw Error('broker_must_listen_on_loopback');
  }
  const health=await getJson(localUrl+'/v1/remote/health');
  verifyBrokerHealth(health,record);
  if(mode==='deployed'&&health.authorized_devices!==0){
    throw Error('fresh_broker_unexpected_authorized_devices');
  }
  if(!origin&&record.public_route?.verified===true)
    throw Error('resident_existing_public_route_requires_explicit_approval');
  let routeStatus=await refreshResidentRoute({yard,record,origin});
  function writeStatus(state,extra={}){
    const status={
      schema:'evercraft.remote-capacity.private-resident-status.v1',
      state,mode,node_id:receipt.node_id,
      broker_instance_id:record.result.instance_id,
      deployment_receipt_hash:record.receipt.receipt_hash,
      source_ref:record.receipt.release_ref,
      observed_at:new Date().toISOString(),
      local_broker_health_verified:state==='healthy',
      ...routeStatus,
      public_https_verified:state==='healthy'&&routeStatus.public_https_verified,
      production_remote_device_authorized_by_this_runner:false,
      remote_agent_enabled_by_this_runner:false,
      public_edge_changed:false,
      ...extra,
    };
    atomicJson(path.join(privateRoot,'status.json'),status);
    return status;
  }
  writeStatus('healthy',{lease_expires_at:record.lease?.expires_at||null});
  return {yard,record,localUrl,mode,writeStatus,async refreshRoute(){
    routeStatus=await refreshResidentRoute({yard,record,origin});
    return routeStatus;
  }};
}

// Persist only allowlisted diagnostic codes, never arbitrary exception text.
export function brokerFailureEvidence(phase,error){
  const phases=['lease_renewal','local_health','route_refresh','status_write'];
  const known=new Set(['lease_renewal_not_ok','resident_broker_health_identity_or_receipt_mismatch',
    'deployment lease authority unavailable','resident_route_hold_contract_required',
    'TimeoutError','AbortError','ECONNREFUSED','ECONNRESET','ETIMEDOUT','EPIPE','ENOENT','EACCES','ENOSPC']);
  const candidates=[error?.cause?.code,error?.code,error?.message,error?.name];
  const code=candidates.find(x=>typeof x==='string'&&(known.has(x)||/^local_http_[1-5][0-9]{2}$/.test(x)));
  return {failure_phase:phases.includes(phase)?phase:'unknown',failure_code:code||'unclassified'};
}
export async function supervisePrivateBroker(options={}){
  const broker=await startPrivateBroker(options);
  console.log(JSON.stringify(broker.writeStatus('healthy'),null,2));
  let closing=false,inFlight=false;
  let ticker=null;
  async function stop(reason,failure={}){
    if(closing)return;
    closing=true;
    if(ticker)clearInterval(ticker);
    let stopVerified=false;
    try{
      const result=await broker.yard.stopDeployment(DEPLOYMENT,{reason:'supervisor_'+reason});
      stopVerified=result?.ok===true&&result?.state==='stopped';
    }catch{}
    broker.writeStatus(stopVerified?'stopped':'stop_unverified',{
      reason,...failure,shutdown_verified:stopVerified,local_broker_health_verified:false,
    });
  }
  process.once('SIGTERM',()=>stop('sigterm').finally(()=>process.exit(0)));
  process.once('SIGINT',()=>stop('sigint').finally(()=>process.exit(0)));
  ticker=setInterval(async()=>{
    if(inFlight||closing)return;
    inFlight=true;
    let phase='lease_renewal';
    try{
      const renewed=await broker.yard.renewDeploymentLease(DEPLOYMENT,{ttlMs:LEASE_TTL});
      if(renewed.ok!==true)throw Error('lease_renewal_not_ok');
      phase='local_health';
      verifyBrokerHealth(
        await getJson(broker.localUrl+'/v1/remote/health'),broker.record
      );
      phase='route_refresh';
      await broker.refreshRoute();
      phase='status_write';
      broker.writeStatus('healthy',{lease_expires_at:renewed.expires_at});
    }catch(e){
      const failure=brokerFailureEvidence(phase,e);
      console.error(JSON.stringify({state:'degraded',reason:'broker_lease_or_health_failed',...failure}));
      process.exitCode=1;
      // A failed status write must not prevent the existing fail-closed stop.
      try{broker.writeStatus('degraded',{...failure,local_broker_health_verified:false});}catch{}
      await stop('lease_or_health_failed',failure);
      process.exit(1);
    }finally{inFlight=false;}
  },RENEW_INTERVAL);
  return broker;
}
const direct=process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url);
if(direct){
  const action=process.argv[2];
  if(process.argv.length!==3||!['--run','--status'].includes(action)){
    console.error('usage: remote-broker-resident.mjs --run|--status');
    process.exit(2);
  }
  if(action==='--status'){
    console.log(JSON.stringify(
      safeJson(path.join(DEFAULT_ROOT,'remote-broker-resident/status.json'))||
        {state:'not_deployed',public_https_verified:false},null,2
    ));
  }else{
    supervisePrivateBroker({
      publicOrigin:process.env.EVERCRAFT_RESIDENT_BROKER_PUBLIC_ORIGIN||'',
      routeApprovalRef:process.env.EVERCRAFT_RESIDENT_BROKER_ROUTE_APPROVAL_REF||'',
    }).catch(e=>{
      console.error(JSON.stringify({
        state:'failed_closed',reason:String(e?.message||e).slice(0,120),
        public_https_verified:false,
      }));
      process.exit(1);
    });
  }
}
