#!/usr/bin/env node
// GET-only role-aware live observation. Never creates authority or approves cutover.
// Unlike the legacy parity probe, an explicitly fenced standby must NOT be writable.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const roles=['standalone','managed','public'];
const domains={
 commercial:['commercial_intake_mode','commercial_writer_authority','exclusive'],
 faie:['faie_writer_mode','faie_writer_authority','exclusive'],
 visual:['visual_writer_mode','visual_writer_authority','trusted_write'],
};
const allowedModes={
 commercial:['legacy','standby','exclusive'],
 faie:['legacy','standby','exclusive','disabled'],
 visual:['legacy','standby','recovered_readonly','signed_raster','trusted_write'],
};
const authorities=['held','contended','unavailable','not_requested','legacy_unfenced','released'];
const digest=v=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const safe=(value,allow)=>allow.includes(value)?value:'unknown';
const projection=h=>Object.fromEntries(Object.entries(domains).map(([k,[m,a]])=>[k,{
 mode:safe(h?.[m],allowedModes[k]),authority:safe(h?.[a],authorities)
}]));
const stableFields=['instance_id','source_release_ref','source_release_ref_bound','deployment_receipt_ref','deployment_receipt_bound','visual_write_phase','visual_write_in_process_only','visual_desk_ingest_ready','visual_desk_ready','faie_native_surface',...Object.values(domains).flatMap(v=>v.slice(0,2))];

export function assessRoleObservation({before={},after={},expectedRefs={},owner='standalone'}={}){
 const failures=[];
 const check=(ok,label)=>{if(!ok)failures.push(label);};
 check(['standalone','managed'].includes(owner),'owner_role_invalid');
 for(const role of roles){
  const a=before[role],b=after[role];
  check(a?.status===200&&b?.status===200&&a.body?.ok===true&&b.body?.ok===true&&
   a.body.service==='evercraft-fabric-local'&&b.body.service===a.body.service&&
   typeof a.body.instance_id==='string'&&a.body.instance_id.length>0&&
   stableFields.every(k=>a.body[k]===b.body[k]),'stable_health:'+role);
  check(a?.body?.source_release_ref_bound===true&&digest(a.body.source_release_ref),'source_binding:'+role);
  for(const h of [a?.body,b?.body]){
   check(h?.read_only===true&&h?.transactional===false&&h?.external_action_authority===false&&
    h?.base44_transport_enabled===false&&h?.edge_attestation_supported===true,'mcp_authority:'+role);
  }
 }
 const a=before.standalone?.body,b=before.managed?.body,p=before.public?.body;
 check(typeof a?.instance_id==='string'&&typeof b?.instance_id==='string'&&a.instance_id!==b.instance_id,'distinct_residents');
 check(typeof a?.instance_id==='string'&&p?.instance_id===a.instance_id&&
  p?.source_release_ref===a.source_release_ref&&JSON.stringify(projection(p))===JSON.stringify(projection(a)),'public_still_standalone');
 check(b?.deployment_receipt_bound===true&&typeof b?.deployment_receipt_ref==='string'&&/^(?:sha256:)?[a-f0-9]{64}$/i.test(b.deployment_receipt_ref),'managed_deployment_binding');
 for(const role of ['standalone','managed']){
  check(digest(expectedRefs[role])&&before[role]?.body?.source_release_ref===expectedRefs[role],'independent_release_pin:'+role);
 }
 const other=owner==='standalone'?'managed':'standalone';
 for(const [name,[mode,authority,ownerMode]] of Object.entries(domains)){
  const writer=before[owner]?.body,standby=before[other]?.body;
  check(writer?.[mode]===ownerMode&&writer?.[authority]==='held','owner_reported:'+name);
  check(standby?.[mode]==='standby'&&['not_requested','contended','unavailable'].includes(standby?.[authority]),'standby_reported:'+name);
 }
 const writer=before[owner]?.body,standby=before[other]?.body;
 check(writer?.visual_write_phase==='ready'&&writer?.visual_write_in_process_only===true&&writer?.visual_desk_ingest_ready===false&&writer?.visual_desk_ready===false,'visual_local_write_capability_reported');
 check(standby?.visual_desk_ingest_ready===false&&standby?.visual_desk_ready===false&&standby?.faie_native_surface===false,'standby_surface_closed_reported');
 check(writer?.faie_native_surface===true,'owner_faie_surface_reported');
 const unique=[...new Set(failures)];
 return {schema:'evercraft.fabric.role-aware-observation.v1',status:unique.length?'HOLD':'REPORTED_ROLE_PATTERN_MATCHED',
  expected_owner:owner==='managed'?'managed':'standalone',
  observed:Object.fromEntries(roles.map(role=>[role,{release_ref:digest(before[role]?.body?.source_release_ref)?before[role].body.source_release_ref:null,roles:projection(before[role]?.body)}])),
  failures:unique,
  unverified:['actual_private_store_identity','credential_custody','kernel_lock_independent_witness','drained_prior_dispatchers','signed_edge_attestation','visual_publication_and_rendering_parity','home_installer_and_proxy_rollback','explicit_owner_cutover_approval'],
  public_cutover_authorized:false,production_mutations:0};
}
function fixture(){
 const a='a'.repeat(40),b='b'.repeat(40);
 const h=(instance,ref,owner)=>({ok:true,service:'evercraft-fabric-local',instance_id:instance,source_release_ref:ref,source_release_ref_bound:true,
 read_only:true,transactional:false,external_action_authority:false,base44_transport_enabled:false,edge_attestation_supported:true,
 commercial_intake_mode:owner?'exclusive':'standby',commercial_writer_authority:owner?'held':'not_requested',
 faie_writer_mode:owner?'exclusive':'standby',faie_writer_authority:owner?'held':'contended',faie_native_surface:owner,
 visual_writer_mode:owner?'trusted_write':'standby',visual_writer_authority:owner?'held':'not_requested',
 visual_write_phase:owner?'ready':null,visual_write_in_process_only:owner,visual_desk_ingest_ready:false,visual_desk_ready:false});
 const before={standalone:{status:200,body:h('standalone',a,true)},managed:{status:200,body:{...h('managed',b,false),deployment_receipt_bound:true,deployment_receipt_ref:'sha256:'+'c'.repeat(64)}}};
 before.public=structuredClone(before.standalone);
 return {before,after:structuredClone(before),expectedRefs:{standalone:a,managed:b},owner:'standalone'};
}
function selfTest(){
 const cases=[
 ['matching reported roles',()=>{},true],
 ['legacy writer',x=>{x.before.standalone.body.commercial_intake_mode='legacy';x.after=structuredClone(x.before);},false],
 ['dual FAIE owner',x=>{x.before.managed.body.faie_writer_mode='exclusive';x.before.managed.body.faie_writer_authority='held';x.after=structuredClone(x.before);},false],
 ['standby visual serving',x=>{x.before.managed.body.visual_desk_ready=true;x.after=structuredClone(x.before);},false],
 ['instance drift',x=>{x.after.managed.body.instance_id='replaced';},false],
 ['public already switched',x=>{x.before.public=structuredClone(x.before.managed);x.after=structuredClone(x.before);},false],
 ['unbound source',x=>{x.before.managed.body.source_release_ref_bound=false;x.after=structuredClone(x.before);},false],
 ['unknown pins',x=>{x.expectedRefs={};},false],
 ['missing health',x=>{delete x.before.managed;},false],
 ['writer awaiting approval',x=>{x.before.standalone.body.visual_write_phase='awaiting_signed_approval';x.after=structuredClone(x.before);},false],
 ['managed writer before public cutover',x=>{const old=x.before.standalone.body,next=x.before.managed.body;for(const k of ['commercial_intake_mode','commercial_writer_authority','faie_writer_mode','faie_writer_authority','faie_native_surface','visual_writer_mode','visual_writer_authority','visual_write_phase','visual_write_in_process_only']){const t=old[k];old[k]=next[k];next[k]=t;}x.before.public=structuredClone(x.before.standalone);x.after=structuredClone(x.before);x.owner='managed';},true],
 ];
 for(const [name,mutate,want] of cases){const x=fixture();mutate(x);const r=assessRoleObservation(x);assert.equal(r.status==='REPORTED_ROLE_PATTERN_MATCHED',want,name);assert.equal(r.public_cutover_authorized,false,name);}
 console.log(cases.length+' role-aware observation assertions PASS');
}
async function collect(){
 const origins={standalone:'http://127.0.0.1:8787',managed:'http://127.0.0.1:18787',public:'https://fabric.systemiacommandcenters.com'};
 return Object.fromEntries(await Promise.all(roles.map(async role=>{
  try{
   const response=await fetch(origins[role]+'/health',{redirect:'error',signal:AbortSignal.timeout(10000),headers:{accept:'application/json','cache-control':'no-cache'}});
   return [role,{status:response.status,body:response.status===200?await response.json():null}];
  }catch{return [role,{status:0,body:null}];}
 })));
}
async function main(){
 const args=process.argv.slice(2);
 if(args.length===1&&args[0]==='--self-test')return selfTest();
 if(args.length!==1&&args.length!==3)throw Error('usage');
 const [owner,standalone,managed]=args;
 if(!['standalone','managed'].includes(owner)||(args.length===3&&(!digest(standalone)||!digest(managed))))throw Error('usage');
 const result=assessRoleObservation({before:await collect(),after:await collect(),expectedRefs:{standalone,managed},owner});
 console.log(JSON.stringify(result,null,2));
 // Observation only: no command here can authorize or perform a switch.
 if(result.status==='HOLD')process.exitCode=2;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(()=>{console.error(JSON.stringify({status:'HOLD',reason:'observation_failed',public_cutover_authorized:false,production_mutations:0}));process.exitCode=2;});
