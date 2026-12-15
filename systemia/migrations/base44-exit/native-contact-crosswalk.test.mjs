import test from 'node:test';
import assert from 'node:assert/strict';
import {SOURCE_ENTITIES} from './commercial-history-review.mjs';
import {crosswalk} from './native-contact-crosswalk.mjs';
const at='2026-12-15T08:00:00Z';
const org=(k,e,state='clear')=>({organization_key:k,contact_emails:[e],contact_subject_refs:['contact:'+k],contact_bindings:[{email:e,subject_ref:'contact:'+k}],state,evidence_ref:'fixture:'+k});
function fixture(){
 const rows={RevenueProspect:[{id:'p',email:'old@example.test',status:'contacted'}],RevenueReceipt:[],ExternalOutreachReceipt:[{id:'e',counterparty_email:'missing@example.test'}],EmailThreadControl:[{id:'t',gmail_thread_id:'thread',hard_stop:true}],OutboundContactLedger:[{id:'l',target_key:'target',normalized_email:'old@example.test',source_thread_id:'thread',suppression_state:'hard'}],OutboundTargetIdentity:[{id:'i',target_key:'target',state:'active',emails_json:'["other@example.test"]'}],RecoveryOutreachLedger:[],RecoveryTargetIdentity:[]};
 return {snapshot:{schema:'evercraft.migration.base44-commercial-history.v1',observed_at:at,read_only:true,sources:Object.entries(SOURCE_ENTITIES).map(([entity_name,app_id])=>({entity_name,app_id,count:rows[entity_name].length,rows:rows[entity_name],limit:500,skip:0,listing_exhausted:true}))},registry:{organizations:[org('a','old@example.test'),org('b','other@example.test','do_not_contact'),org('c','unrelated@example.test')]},now:Date.parse(at)};
}
test('exact routes hold prior contacts, preserve stronger stops, and never infer shared domains',()=>{
 const f=fixture(),before=JSON.stringify(f),r=crosswalk(f);
 assert.equal(r.summary.organizations_requiring_review,2);
 assert.equal(r.summary.clear_organizations_recommended_for_hold,1);
 assert.equal(r.summary.ambiguous_claims,1);
 assert.equal(r.summary.unmatched_claims,1);
 assert.equal(r.private_proposals.find(x=>x.organization_key==='b').proposed_state,'do_not_contact');
 assert.equal(r.private_proposals.find(x=>x.organization_key==='a').proposed_state,'review_required');
 assert.ok(!r.private_proposals.some(x=>x.organization_key==='c'));
 assert.equal(r.summary.send_authority,false);
 assert.equal(JSON.stringify(f),before);
 assert.ok(!JSON.stringify(r.summary).includes('@'));
});
test('ambiguous registry route and duplicate subject bindings held',()=>{
 const a=fixture();a.registry.organizations.push(org('d','old@example.test'));assert.throws(()=>crosswalk(a),/hold/);
 const b=fixture();b.registry.organizations[1].contact_subject_refs=['contact:a'];assert.throws(()=>crosswalk(b),/hold/);
});
test('no legacy match does not clear or authorize anything',()=>{
 const f=fixture();f.registry.organizations=[org('c','unrelated@example.test')];const r=crosswalk(f);
 assert.equal(r.summary.matched_claims,0);assert.equal(r.summary.send_authority,false);assert.equal(r.summary.registry_mutated,false);
});
