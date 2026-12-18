import test from 'node:test';
import assert from 'node:assert/strict';
import {SOURCE_ENTITIES} from './commercial-history-review.mjs';
import {buildNativeCrosswalk,prepareNativeRegistryCommissioning,prepareCombinedNativeRegistryCommissioning} from './commercial-native-crosswalk.mjs';
const at='2026-12-15T08:00:00Z',now=Date.parse(at);
const org=(key,route,state='clear')=>({organization_key:key,state,evidence_ref:'fixture',contact_emails:[route],contact_subject_refs:['contact:'+key],contact_bindings:[{email:route,subject_ref:'contact:'+key}]});
function fixture(){
 const rows={RevenueProspect:[{id:'p1',prospect_key:'pk1',email:'a@example.test',status:'do_not_contact'},{id:'p2',prospect_key:'pk2',email:'other@example.test'}],
 RevenueReceipt:[{id:'v1',prospect_id:'p1',prospect_key:'pk1'},{id:'v2',prospect_id:'p1',prospect_key:'pk2'}],
 ExternalOutreachReceipt:[{id:'e1',counterparty_email:'a@example.test'}],
 EmailThreadControl:[{id:'t1',gmail_thread_id:'thread1',hard_stop:true}],
 OutboundContactLedger:[{id:'l1',target_key:'old1',normalized_email:'a@example.test',source_thread_id:'thread1',touch_state:'held'}],
 OutboundTargetIdentity:[{id:'i1',target_key:'old1',state:'active',emails_json:'["a@example.test"]'}],
 RecoveryOutreachLedger:[{id:'r1',target_key:'old1',route:'a@example.test'}],
 RecoveryTargetIdentity:[{id:'ri1',target_key:'old1'}]};
 const snapshot={schema:'evercraft.migration.base44-commercial-history.v1',observed_at:at,read_only:true,sources:Object.entries(SOURCE_ENTITIES).map(([entity_name,app_id])=>({entity_name,app_id,rows:rows[entity_name],count:rows[entity_name].length,limit:500,skip:0,listing_exhausted:true}))};
 return {snapshot,registry:{organizations:[org('one','a@example.test'),org('two','b@example.test','review_required')]}};
}
const run=({snapshot,registry})=>buildNativeCrosswalk(snapshot,registry,{now});
test('exact explicit route and linked historical records are review candidates only',()=>{
 const f=fixture(),before=JSON.stringify(f),r=run(f);
 const get=id=>r.review_candidates.find(x=>x.source_id===id);
 assert.equal(get('p1').native_subject_ref,'contact:one');
 assert.equal(get('v1').native_organization_key,'one');
 assert.equal(get('v1').native_subject_ref,null);
 assert.equal(get('v2').native_organization_key,null);
 assert.equal(get('p2').native_organization_key,null); // same domain is not identity
 assert.equal(get('t1').native_organization_key,'one');
 assert.ok(get('t1').reasons.includes('legacy_hold_or_stop_indicator'));
 assert.equal(r.summary.native_clear_organizations_with_legacy_hold_candidates,1);
 assert.equal(r.summary.native_ledger_mutated,false);
 assert.equal(r.summary.send_authority,false);
 assert.ok(r.review_candidates.every(x=>x.disposition==='review_only'&&!x.send_authority));
 assert.equal(JSON.stringify(f),before);
 assert.ok(!JSON.stringify(r.summary).includes('contact:one'));
});
test('conflicting target routes stay ambiguous; every implicated org preserves review hold',()=>{
 const f=fixture(),source=f.snapshot.sources.find(x=>x.entity_name==='OutboundTargetIdentity');
 source.rows[0].emails_json='["a@example.test","b@example.test"]';
 const r=run(f),l=r.review_candidates.find(x=>x.source_id==='l1');
 assert.equal(l.native_organization_key,null);assert.equal(l.native_subject_ref,null);
 assert.deepEqual(l.organization_candidates,['one','two']);
 assert.equal(r.summary.native_organizations_with_legacy_hold_candidates,2);
});
test('missing legacy identity and missing explicit subject binding are never repaired implicitly',()=>{
 const f=fixture();delete f.registry.organizations[0].contact_bindings;
 const source=f.snapshot.sources.find(x=>x.entity_name==='OutboundTargetIdentity');source.rows=[];source.count=0;
 const r=run(f),l=r.review_candidates.find(x=>x.source_id==='l1');
 assert.equal(l.native_subject_ref,null);assert.ok(l.reasons.includes('legacy_target_identity_missing'));
 assert.ok(l.reasons.includes('no_explicit_direct_subject_binding'));
});
test('malformed or ambiguous native registry is held',()=>{
 for(const mutate of [f=>f.registry.organizations[1].contact_emails.push('a@example.test'),f=>f.registry.organizations[1].contact_subject_refs.push('contact:one'),f=>f.registry.organizations[0].contact_bindings[0].subject_ref='contact:two',f=>f.registry.organizations=[]]){
  const f=fixture();mutate(f);assert.throws(()=>run(f),/crosswalk_hold/);
 }
});

test('initial commissioning review downgrades clear legacy contact and preserves other proposed holds',()=>{
 const f=fixture(),before=JSON.stringify(f);
 f.registry.organizations.push(org('three','fresh@example.test'));
 const input=JSON.stringify(f),r=prepareNativeRegistryCommissioning(f.snapshot,f.registry,{now});
 assert.equal(r.registry.organizations[0].state,'review_required');
 assert.equal(r.registry.organizations[1].state,'review_required');
 assert.equal(r.registry.organizations[2].state,'clear');
 assert.equal(r.summary.newly_held,1);assert.equal(r.summary.candidate_clear,1);
 assert.equal(r.summary.send_authority,false);assert.equal(r.summary.identity_authority_verified,false);
 assert.equal(r.summary.provider_history_verified,false);assert.equal(r.summary.canonical_registry_mutated,false);
 assert.equal(JSON.stringify(f),input);assert.notEqual(input,before);
});
test('historical prior-contact alone cannot escape commissioning review',()=>{
 const f=fixture();
 f.snapshot.sources.find(x=>x.entity_name==='RevenueProspect').rows[1].status='contacted';
 f.registry.organizations.push(org('three','other@example.test'));
 const r=prepareNativeRegistryCommissioning(f.snapshot,f.registry,{now});
 assert.equal(r.registry.organizations[2].state,'review_required');
 assert.ok(run(f).review_candidates.find(x=>x.source_id==='p2').reasons.includes('legacy_prior_contact_review_required'));
});
test('explicit no-followup flag remains held even without other stop markers',()=>{
 const f=fixture();
 const p=f.snapshot.sources.find(x=>x.entity_name==='RevenueProspect').rows[1];p.no_automated_followup=true;
 f.registry.organizations.push(org('three','other@example.test'));
 assert.equal(prepareNativeRegistryCommissioning(f.snapshot,f.registry,{now}).registry.organizations[2].state,'review_required');
});
test('commissioning rejects any unmapped route and preserves existing do-not-contact',()=>{
 const f=fixture();f.registry.organizations[0].state='do_not_contact';
 assert.equal(prepareNativeRegistryCommissioning(f.snapshot,f.registry,{now}).registry.organizations[0].state,'do_not_contact');
 delete f.registry.organizations[1].contact_bindings;
 assert.throws(()=>prepareNativeRegistryCommissioning(f.snapshot,f.registry,{now}),/crosswalk_hold/);
});

function archiveFixture(){
 const time='2026-12-15T07:55:00Z';
 return {listing:{schema:'evercraft.systemia.gmail-history-checkpoint.v1',scope:'sent',
 query:'in:anywhere -in:drafts in:sent',listing_exhausted:true,next_page:null,pages:1,
 mailbox_binding_ref:'a'.repeat(64),started_at:'2026-12-15T07:00:00Z',ids:['m1','m2']},
 rows:[{message_id:'m1',thread_id:'t1',direction:'outbound',occurred_at:'2026-12-14T00:00:00Z',
 from_address:'owner@example.test',to_addresses:['alternate@provider.test']}],
 receipt:{schema:'evercraft.systemia.gmail-archive-heartbeat.v1',status:'checkpoint_saved',
 provider_requests:1,send_authority:false,coverage_verified:false,provider_send_performed:false,
 tick:Math.floor(Date.parse(time)/300000),at:time,reason:null,listed_ids:2,metadata_saved:1,
 listing_exhausted:true,checkpoint_saved:true,full_history_confirmed:false,provider_quota_verified:false}};
}
test('provider-positive relationship missing from legacy still held, including explicit alternate route',()=>{
 const f=fixture();f.registry.organizations.push(org('three','fresh@provider.test'),org('four','unseen@example.test'));
 const three=f.registry.organizations[2];three.contact_emails.push('alternate@provider.test');
 three.contact_bindings.push({email:'alternate@provider.test',subject_ref:'contact:three'});
 const a=archiveFixture(),before=JSON.stringify([f,a]);
 const r=prepareCombinedNativeRegistryCommissioning(f.snapshot,f.registry,a,{now});
 assert.equal(r.summary.provider_prior_contact_organizations,1);
 assert.equal(r.summary.provider_prior_contact_with_legacy_candidate_clear,1);
 assert.equal(r.review[2].provider_prior_contact_observed,true);
 assert.equal(r.review[3].provider_prior_contact_observed,false);
 assert.equal(r.summary.candidate_clear,0);
 assert.ok(r.registry.organizations.every(o=>o.state!=='clear'));
 assert.equal(r.summary.send_authority,false);
 assert.equal(r.summary.canonical_registry_mutated,false);
 assert.equal(JSON.stringify([f,a]),before);
 assert.ok(!JSON.stringify(r.summary).includes('provider.test'));
});
test('combined review retains stronger suppression and fails closed on mismatched checkpoint',()=>{
 const f=fixture();f.registry.organizations[0].state='do_not_contact';f.registry.organizations[1].state='customer_hold';
 const a=archiveFixture(),r=prepareCombinedNativeRegistryCommissioning(f.snapshot,f.registry,a,{now});
 assert.equal(r.registry.organizations[0].state,'do_not_contact');
 assert.equal(r.registry.organizations[1].state,'customer_hold');
 a.receipt.metadata_saved=0;
 assert.throws(()=>prepareCombinedNativeRegistryCommissioning(f.snapshot,f.registry,a,{now}),/review_hold/);
});
