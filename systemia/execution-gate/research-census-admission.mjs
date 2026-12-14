// Research Census fixed-workload admission candidate. No transport, execution,
// grant creation, route registration, or caller-controlled command/path.
import {EvercraftExecutionGate,requestFingerprint} from './gate.mjs';
export const CENSUS=Object.freeze({
 capability:'research-census-v1',product:'systemia',scope:'research.census.run',
 resource:'research-census:approved-roots-v1',node:'nextgen',dispatcher:'research-census',
 metric:'research_census_requests',read_scope:'research.census.read',cancel_scope:'research.census.cancel',root_ids:Object.freeze(['gems-evidence','engineering-storage','research-workspace']),
 budget:Object.freeze({wall_seconds:120,cpu_seconds:90,max_memory_bytes:512*1024*1024,cpu_quota_millicores:750,max_tasks:32,max_files:100000,max_output_bytes:16*1024*1024,network:false,source_write:false,paid_compute:false})
});
const hash=x=>typeof x==='string'&&/^sha256:[a-f0-9]{64}$/.test(x);
const denied=reason=>({status:'held',reason,dispatch_allowed:false,execution_performed:false});
const exact=(obj,keys)=>obj!==null&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
export function normalizeCensusRequest(request){
 if(!exact(request,['schema','request_id'])||request.schema!=='evercraft.research-census.request.v1'||
 typeof request.request_id!=='string'||!/^[a-f0-9]{32}$/.test(request.request_id))throw Error('invalid_census_request');
 return Object.freeze({schema:request.schema,request_id:request.request_id});
}
export function censusLeaseId(actor,requestId){
 return 'census_'+requestFingerprint({request:{actor,request_id:requestId}}).slice(7);
}
export function censusRequestFingerprint({request,actor,grantId,sourceSha,rootManifestHash}){
 const req=normalizeCensusRequest(request);
 return requestFingerprint({request:{...req,actor_ref:actor,grant_id:grantId,capability:CENSUS.capability,
  node:CENSUS.node,source_sha:sourceSha,root_manifest_sha256:rootManifestHash,root_ids:CENSUS.root_ids,budget:CENSUS.budget}});
}
export function isCensusLease(lease,{actor,leaseId,fingerprint}){
 return lease?.lease_id===leaseId&&lease.actor_ref===actor&&lease.passport_product===CENSUS.product&&
  lease.scope===CENSUS.scope&&lease.resource_ref===CENSUS.resource&&lease.specialist_slug===CENSUS.dispatcher&&
  lease.route_mode==='registered_internal'&&hash(lease.request_fingerprint)&&
  (fingerprint===undefined||lease.request_fingerprint===fingerprint)&&lease.meter?.subject_ref===actor&&
  lease.meter?.product===CENSUS.product&&lease.meter?.metric===CENSUS.metric&&lease.meter?.quantity===1;
}
// The trusted gateway supplies resolvePrincipal, using its verified session.
// The trusted owner configuration supplies immutable source and root-manifest
// pins; neither is sourced from a plugin request or Courier payload.
// This is PREPARE only: a later resident must independently establish
// allocated physical capacity, durable attempt identity and active authority.
export function createResearchCensusAdmission({gate,resolvePrincipal,sourceSha,rootManifestHash}={}){
 if(!(gate instanceof EvercraftExecutionGate)||typeof resolvePrincipal!=='function'||
 typeof sourceSha!=='string'||!/^[a-f0-9]{40}$/.test(sourceSha)||!hash(rootManifestHash))throw Error('trusted_census_configuration_required');
 return async function prepare(request,transportContext){
  let req;
  try{req=normalizeCensusRequest(request)}catch{return denied('invalid_request')}
  try{
   const principal=await resolvePrincipal(transportContext);
   if(!principal||typeof principal.subject_ref!=='string'||!principal.subject_ref||
    principal.subject_ref.length>200||!Number.isFinite(Date.parse(principal.expires_at))||
    Date.parse(principal.expires_at)<=Date.now())return denied('authentication_required');
   const actor=principal.subject_ref;
   const auth=gate.passport.authorize({subject_ref:actor,product:CENSUS.product,scope:CENSUS.scope,resource_ref:CENSUS.resource});
   if(auth.decision!=='allow'||!auth.grant_id)return denied('scope_denied');
   const fingerprint=censusRequestFingerprint({request:req,actor,grantId:auth.grant_id,sourceSha,rootManifestHash});
   const leaseId=censusLeaseId(actor,req.request_id);
   const bound=lease=>isCensusLease(lease,{actor,leaseId,fingerprint});
   const prior=gate.getLease(leaseId);
   if(prior){
    if(!bound(prior))return denied('request_identity_conflict');
    return {status:'already_recorded',lease_id:leaseId,request_fingerprint:fingerprint,dispatch_allowed:false,execution_performed:false};
   }
   // No public fallback and no implicit quota. Existing Passport and Meter
   // must permit this exact resource and one bounded request.
   const p=gate.prepareExecution({lease_id:leaseId,idempotency_key:leaseId+':prepare',
    actor_ref:actor,passport_product:CENSUS.product,scope:CENSUS.scope,resource_ref:CENSUS.resource,
    specialist_slug:CENSUS.dispatcher,route_mode:'registered_internal',request_fingerprint:fingerprint,
    meter:{subject_ref:actor,product:CENSUS.product,metric:CENSUS.metric,quantity:1,unit:'request'},
    hold_seconds:120,permit_ttl_seconds:120});
   if(!bound(p.lease))return denied('gate_not_prepared');
   if(p.duplicate)return {status:'already_recorded',lease_id:leaseId,request_fingerprint:fingerprint,dispatch_allowed:false,execution_performed:false};
   if(p.state!=='prepared'||p.dispatch_allowed!==false||p.lease.authorization_grant_id!==auth.grant_id||
    !hash(p.lease.passport_permit_receipt)||!hash(p.lease.meter_reservation_receipt))return denied('gate_not_prepared');
   return {status:'prepared',lease_id:leaseId,request_fingerprint:fingerprint,dispatch_allowed:false,execution_performed:false};
  }catch{return denied('admission_held')}
 };
}
