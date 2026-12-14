// Private, owner-bound lease observation and pre-start cancellation.
// No public route registration, raw receipt export, or running-process control.
import {EvercraftExecutionGate} from './gate.mjs';
import {CENSUS,normalizeCensusRequest,censusLeaseId,isCensusLease} from './research-census-admission.mjs';
const unavailable=()=>({status:'unavailable',execution_verified:false});
const known=new Set(['preparing','prepared','prepare_failed','started','start_failed','completed','cancelled']);
export function createResearchCensusControl({gate,resolvePrincipal}={}){
 if(!(gate instanceof EvercraftExecutionGate)||typeof resolvePrincipal!=='function')throw Error('trusted_census_control_required');
 async function resolve(request,transportContext,scope){
  const req=normalizeCensusRequest(request),principal=await resolvePrincipal(transportContext);
  if(!principal||typeof principal.subject_ref!=='string'||!principal.subject_ref||principal.subject_ref.length>200||
   !(Date.parse(principal.expires_at)>Date.now()))return null;
  const actor=principal.subject_ref;
  const auth=gate.passport.authorize({subject_ref:actor,product:CENSUS.product,scope,resource_ref:CENSUS.resource});
  if(auth.decision!=='allow'||!auth.grant_id)return null;
  const leaseId=censusLeaseId(actor,req.request_id),lease=gate.getLease(leaseId);
  if(!isCensusLease(lease,{actor,leaseId})||!known.has(lease.state))return null;
  return {leaseId,lease};
 }
 return Object.freeze({
  async status(request,context){
   try{
    const resolved=await resolve(request,context,CENSUS.read_scope);
    if(!resolved)return unavailable();
    // A completed lease is not itself a verified NextGen result. Never export
    // the unverified evidence locator, raw identity, route, permit or quota.
    return {status:'recorded',lease_state:resolved.lease.state,
     execution_verified:false,receipt_available:false};
   }catch{return unavailable()}
  },
  async cancel(request,context){
   try{
    const resolved=await resolve(request,context,CENSUS.cancel_scope);
    if(!resolved)return unavailable();
    const {leaseId,lease}=resolved;
    if(lease.state==='cancelled')return {status:'cancelled',execution_verified:false};
    if(lease.state!=='prepared')return {status:'not_cancellable',execution_verified:false};
    // Gate serializes this operation against start. Never infer that an
    // already-started process stopped, or attempt generic remote kill.
    const result=gate.cancelExecution({lease_id:leaseId,idempotency_key:leaseId+':cancel',reason:'authenticated_census_prestart_cancel'});
    if(result.state!=='cancelled'||!isCensusLease(result.lease,{actor:lease.actor_ref,leaseId}))return unavailable();
    return {status:'cancelled',execution_verified:false};
   }catch{return unavailable()}
  }
 });
}
