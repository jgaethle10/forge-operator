#!/usr/bin/env node
// Source-only read-only preflight for #403. No route lease, checkout or deployment writes.
import {readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const service='evercraft-fabric-local';
const fields=['capability_count','read_only','transactional','external_action_authority','mcp_read_only','human_offer_checkout_enabled','human_offer_checkout_requires_explicit_confirmation','website_audit_inquiry_available','base44_transport_enabled','checkout_purchase_intent_configured','checkout_direct_offer_ops_configured','checkout_operational_state'];
export function assess(record,standalone,managed,publicHealth){
 const failures=[];
 const check=(ok,name)=>{if(!ok)failures.push(name)};
 const h=[standalone,managed,publicHealth];
 check(h.every(x=>x?.ok===true&&x.service===service),'fabric_health');
 const ref=managed?.source_release_ref;
 check(typeof ref==='string'&&/^[a-f0-9]{40}$/i.test(ref)&&h.every(x=>x?.source_release_ref_bound===true&&x.source_release_ref===ref),'source_revision_parity');
 check(record?.state==='ready'&&record?.receipt?.workload_class==='systemia.fabric-local-mcp.v1','yard_ready_workload');
 check(typeof record?.result?.instance_id==='string'&&record.result.instance_id.length>0&&managed?.instance_id===record.result.instance_id,'yard_instance_match');
 const receipt=record?.receipt?.receipt_hash;
 check(typeof receipt==='string'&&/^(?:sha256:)?[a-f0-9]{64}$/i.test(receipt)&&managed?.deployment_receipt_bound===true&&managed.deployment_receipt_ref===receipt,'yard_receipt_match');
 for(const key of fields)check(standalone?.[key]!==undefined&&managed?.[key]!==undefined&&standalone[key]===managed[key],'health_parity:'+key);
 check(Number.isSafeInteger(managed?.capability_count)&&managed.capability_count>0,'catalog_nonempty');
 check(managed?.read_only===true&&managed?.mcp_read_only===true&&managed?.transactional===false&&managed?.external_action_authority===false&&managed?.base44_transport_enabled===false,'read_only_authority');
 check(Array.isArray(standalone?.tools)&&Array.isArray(managed?.tools)&&JSON.stringify([...standalone.tools].sort())===JSON.stringify([...managed.tools].sort())&&managed.tools.includes('list_evercraft_capabilities'),'reported_tools_parity');
 const publicMatchesManaged=Boolean(managed?.instance_id&&publicHealth?.instance_id===managed.instance_id&&publicHealth?.deployment_receipt_bound===true&&publicHealth?.deployment_receipt_ref===receipt);
 return {schema:'evercraft.fabric.managed-preflight.v1',health_preflight_ok:failures.length===0,failures,public_matches_managed:publicMatchesManaged,public_matches_standalone:Boolean(standalone?.instance_id&&publicHealth?.instance_id===standalone.instance_id),cutover_authorized:false,actual_mcp_protocol_verified:false,paid_checkout_verified:false,independent_attestation_verified:false,production_mutations:0};
}
function selfTest(){
 const hash='sha256:'+'a'.repeat(64);
 const base={ok:true,service,source_release_ref:'b'.repeat(40),source_release_ref_bound:true,capability_count:3,read_only:true,transactional:false,external_action_authority:false,mcp_read_only:true,human_offer_checkout_enabled:true,human_offer_checkout_requires_explicit_confirmation:true,website_audit_inquiry_available:true,base44_transport_enabled:false,checkout_purchase_intent_configured:true,checkout_direct_offer_ops_configured:true,checkout_operational_state:'test',tools:['list_evercraft_capabilities']};
 const a={...base,instance_id:'a'}, b={...base,instance_id:'b',deployment_receipt_bound:true,deployment_receipt_ref:hash};
 const record={state:'ready',result:{instance_id:'b'},receipt:{workload_class:'systemia.fabric-local-mcp.v1',receipt_hash:hash}};
 assert.equal(assess(record,a,b,a).health_preflight_ok,true);
 assert.equal(assess(record,a,b,a).public_matches_managed,false);
 assert.equal(assess(record,a,b,b).public_matches_managed,true);
 assert.equal(assess(record,a,{...b,human_offer_checkout_enabled:false},a).health_preflight_ok,false);
 assert.equal(assess(record,a,{...b,deployment_receipt_ref:'wrong'},a).health_preflight_ok,false);
 assert.equal(assess(record,a,{...b,instance_id:'stale'},a).health_preflight_ok,false);
 assert.equal(assess(record,a,{...b,source_release_ref:'c'.repeat(40)},a).health_preflight_ok,false);
 assert.equal(assess(record,a,{...b,tools:[]},a).health_preflight_ok,false);
 assert.equal(assess(record,a,b,b).cutover_authorized,false);
 console.log('9 self-test assertions PASS');
}
async function main(){
 if(process.argv.includes('--self-test'))return selfTest();
 const file=join(homedir(),'.local/state/evercraft/organism/compute/control/yard/evercraft-fabric-local-resident.json');
 const before=await readFile(file,'utf8'), record=JSON.parse(before);
 const url=new URL(record.result.local_url);
 if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!url.port||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw Error('managed_origin_invalid');
 const get=async origin=>{
  const r=await fetch(origin+'/health',{redirect:'error',signal:AbortSignal.timeout(10000),headers:{'cache-control':'no-cache',accept:'application/json'}});
  if(!r.ok)throw Error('health_http_'+r.status);
  return r.json();
 };
 const [a,b,p]=await Promise.all([get('http://127.0.0.1:8787'),get(url.origin),get('https://fabric.systemiacommandcenters.com')]);
 const result=assess(record,a,b,p);
 const after=JSON.parse(await readFile(file,'utf8'));
 if(after?.result?.instance_id!==record.result.instance_id||after?.result?.local_url!==record.result.local_url||after?.receipt?.receipt_hash!==record.receipt.receipt_hash||after?.state!==record.state){
  result.health_preflight_ok=false;result.failures.push('yard_deployment_changed_during_probe');
 }
 console.log(JSON.stringify(result,null,2));
 if(!result.health_preflight_ok)process.exitCode=1;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(e=>{console.error(JSON.stringify({error_type:e.name,health_preflight_ok:false,cutover_authorized:false,production_mutations:0}));process.exitCode=1});
