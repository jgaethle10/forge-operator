#!/usr/bin/env node
// Read-only supplemental admission gate. Does not replace MCP parity,
// owner-private storage/dispatcher custody, signed attestation or authorization.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const routes={
 findmypart:'/api/findmypart/readiness',
 signal:'/api/signal/readiness',
 audit:'/api/website-audit/readiness',
 closeout:'/api/closeout/readiness',
 partners:'/api/partners/readiness',
 faie:'/api/faie/health',
};
const bools={
 findmypart:['intake_available','payment_ready','payment_verified'],
 signal:['intake_available','payment_ready','payment_verified'],
 audit:['intake_available','payment_ready','payment_verified'],
 closeout:['intake_available','notification_ready','checkout_available','payment_verified'],
};
const schemas={
 findmypart:'evercraft.findmypart.intake-readiness.v1',
 signal:'evercraft.signal.intake-readiness.v1',
 audit:'evercraft.website-audit.intake-readiness.v1',
 closeout:'evercraft.closeout.intake-readiness.v1',
};
const privacy=['visitor_point_queries_persisted','visitor_site_locations_persisted'];
const durable='configured_persistent_or_operator_managed';
export function assess(snapshots, expectedRef){
 const failures=[], unverified=[];
 const check=(ok,label)=>{if(!ok)failures.push(label);};
 const names=['standalone','managed','public'];
 const [a,b,p]=names.map(n=>snapshots[n]);
 check(typeof expectedRef==='string'&&/^[a-f0-9]{40}$/.test(expectedRef),'expected_source');
 for(const n of names){
  const s=snapshots[n];
  const h=s?.before?.body, z=s?.after?.body;
  check(s?.before?.status===200&&s?.after?.status===200&&h?.ok===true&&z?.ok===true&&
   h.service==='evercraft-fabric-local'&&z.service===h.service&&
   h.source_release_ref_bound===true&&z.source_release_ref_bound===true&&
   h.source_release_ref===expectedRef&&z.source_release_ref===expectedRef&&
   typeof h.instance_id==='string'&&h.instance_id.length>0&&h.instance_id===z.instance_id,'stable_source:'+n);
  check(h?.edge_attestation_supported===true&&z?.edge_attestation_supported===true&&
   h?.edge_attestation_allocator_authority_exposed===false&&z?.edge_attestation_allocator_authority_exposed===false&&
   h?.visual_desk_ingest_ready===true&&z?.visual_desk_ingest_ready===true,'health_authority:'+n);
  for(const [key,fields] of Object.entries(bools)){
   const v=s?.[key]?.body;
   check(s?.[key]?.status===200&&v?.schema===schemas[key]&&fields.every(k=>typeof v[k]==='boolean'),'schema:'+n+':'+key);
   check(v?.payment_verified===false&&(key==='closeout'||v?.payment_ready===false),'payment_authority:'+n+':'+key);
  }
  const f=s?.faie?.body, archive=f?.land_history_archive;
  check(s?.faie?.status===200&&f?.ok===true&&f.fabric_native===true&&
   f.edge_state_persistence===durable&&archive?.status==='active'&&
   archive.public_region_history_only===true&&privacy.every(k=>archive[k]===false)&&
   Number.isSafeInteger(archive.archived_records)&&archive.archived_records>=0&&
   Number.isSafeInteger(archive.public_regions)&&archive.public_regions>=0,'durable_private_history:'+n);
 }
 check(b?.before?.body?.deployment_receipt_bound===true&&b?.after?.body?.deployment_receipt_bound===true&&
   typeof b.before.body.deployment_receipt_ref==='string'&&/^(?:sha256:)?[a-f0-9]{64}$/i.test(b.before.body.deployment_receipt_ref)&&
   b.before.body.deployment_receipt_ref===b.after.body.deployment_receipt_ref,'managed_deployment_stable');
 check(typeof a?.before?.body?.instance_id==='string'&&p?.before?.body?.instance_id===a.before.body.instance_id&&
   b?.before?.body?.instance_id!==a.before.body.instance_id,'public_still_standalone');
 for(const [key,fields] of Object.entries(bools)){
  for(const n of ['managed','public']){
   check(fields.every(k=>a?.[key]?.body?.[k]===snapshots[n]?.[key]?.body?.[k]),'readiness_parity:'+n+':'+key);
  }
 }
 for(const n of ['managed','public']){
  const aa=a?.faie?.body?.land_history_archive, bb=snapshots[n]?.faie?.body?.land_history_archive;
  check(['archived_records','public_regions','earliest_record_date','latest_record_date'].every(k=>aa?.[k]===bb?.[k]),'history_observation_parity:'+n);
 }
 if(names.every(n=>snapshots[n]?.partners?.status===403))unverified.push('authorized_partners_intake');
 else check(names.every(n=>snapshots[n]?.partners?.status===200),'partners_status_parity');
 // Matching public booleans/counts never establish actual storage identity,
 // credential custody, signed attestation, or single dispatcher ownership.
 unverified.push('private_store_custody','single_dispatcher_ownership','independent_signed_attestation','ingress_reconciler_compatibility','owner_cutover_authorization');
 return {schema:'evercraft.fabric.stateful-ingress-admission.v1',readiness_preflight_ok:failures.length===0,failures,unverified,cutover_authorized:false,production_mutations:0};
}
function fixture(){
 const pin='a'.repeat(40);
 const one=(id)=>({before:{status:200,body:{ok:true,service:'evercraft-fabric-local',instance_id:id,source_release_ref:pin,source_release_ref_bound:true,edge_attestation_supported:true,edge_attestation_allocator_authority_exposed:false,visual_desk_ingest_ready:true}},
   ...Object.fromEntries(Object.entries(bools).map(([k,v])=>[k,{status:200,body:{schema:schemas[k],...Object.fromEntries(v.map(x=>[x,x==='intake_available'||x==='notification_ready']))}}])),
   partners:{status:403},faie:{status:200,body:{ok:true,fabric_native:true,edge_state_persistence:durable,land_history_archive:{status:'active',public_region_history_only:true,visitor_point_queries_persisted:false,visitor_site_locations_persisted:false,archived_records:0,public_regions:0,earliest_record_date:null,latest_record_date:null}}}});
 const x={standalone:one('standalone'),managed:one('managed'),public:one('standalone')};
 Object.assign(x.managed.before.body,{deployment_receipt_bound:true,deployment_receipt_ref:'sha256:'+'b'.repeat(64)});
 for(const s of Object.values(x))s.after=structuredClone(s.before);
 return [x,pin];
}
function selfTest(){
 const cases=[
  ['clean',()=>{},true],
  ['findmypart unavailable',x=>{x.managed.findmypart.body.intake_available=false;},false],
  ['notification mismatch',x=>{x.managed.closeout.body.notification_ready=false;},false],
  ['temporary history',x=>{x.managed.faie.body.edge_state_persistence='private_tmp_rebuildable';},false],
  ['privacy regression',x=>{x.managed.faie.body.land_history_archive.visitor_point_queries_persisted=true;},false],
  ['archive count mismatch',x=>{x.managed.faie.body.land_history_archive.archived_records=1;},false],
  ['unexpected payment authority',x=>{x.managed.signal.body.payment_verified=true;},false],
  ['source drift',x=>{x.managed.after.body.source_release_ref='c'.repeat(40);},false],
  ['instance replaced',x=>{x.managed.after.body.instance_id='changed';},false],
  ['wrong public upstream',x=>{x.public.before.body.instance_id='managed';x.public.after.body.instance_id='managed';},false],
  ['missing readiness field',x=>{delete x.managed.audit.body.intake_available;},false],
  ['failed GET',x=>{x.managed.signal={status:503};},false],
  ['receipt changed',x=>{x.managed.after.body.deployment_receipt_ref='sha256:'+'c'.repeat(64);},false],
  ['missing signature support',x=>{x.managed.before.body.edge_attestation_supported=false;},false],
 ];
 for(const [name,mutate,want] of cases){
  const [x,pin]=fixture();mutate(x);const r=assess(x,pin);
  assert.equal(r.readiness_preflight_ok,want,name);assert.equal(r.cutover_authorized,false,name);
  assert.ok(r.unverified.includes('authorized_partners_intake'),name);
 }
 console.log(cases.length+' stateful admission assertions PASS');
}
async function collect(origin){
 async function get(route){
  try{
   const r=await fetch(origin+route,{redirect:'error',signal:AbortSignal.timeout(10000),headers:{accept:'application/json','cache-control':'no-cache'}});
   return {status:r.status,body:r.status===200?await r.json():null};
  }catch{return {status:0,body:null};}
 }
 const before=await get('/health');
 const values=Object.fromEntries(await Promise.all(Object.entries(routes).map(async ([k,v])=>[k,await get(v)])));
 return {before,...values,after:await get('/health')};
}
async function main(){
 if(process.argv[2]==='--self-test')return selfTest();
 const ref=process.argv[2];
 if(!/^[a-f0-9]{40}$/.test(ref||''))throw Error('expected exact release argument');
 const origins={standalone:'http://127.0.0.1:8787',managed:'http://127.0.0.1:18787',public:'https://fabric.systemiacommandcenters.com'};
 const result=assess(Object.fromEntries(await Promise.all(Object.entries(origins).map(async ([k,v])=>[k,await collect(v)]))),ref);
 console.log(JSON.stringify(result,null,2));
 if(!result.readiness_preflight_ok)process.exitCode=1;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(e=>{console.error(JSON.stringify({error_type:e.name,readiness_preflight_ok:false,cutover_authorized:false,production_mutations:0}));process.exitCode=1});
