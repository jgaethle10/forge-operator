import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {SOURCE_ENTITIES,reviewLegacyCommercialHistory,readLegacyCommercialHistory} from './commercial-history-review.mjs';
const at='2026-12-15T08:00:00Z',now=Date.parse(at);
function fixture(){
 const rows={
 RevenueProspect:[{id:'p1',prospect_key:'k1',email:'private@example.test',status:'contacted'},{id:'p2',prospect_key:'k2',status:'do_not_contact'}],
 RevenueReceipt:[{id:'v1',receipt_key:'r1',prospect_id:'p1',prospect_key:'k1'},{id:'v2',receipt_key:'r2',prospect_id:'p1',prospect_key:'k2'},{id:'v3',receipt_key:'r3',prospect_id:'missing'},{id:'v4',receipt_key:'r4',receipt_type:'payment_verified'}],
 ExternalOutreachReceipt:[{id:'e1',counterparty_email:'private@example.test'}],
 EmailThreadControl:[{id:'t1',gmail_thread_id:'private-thread',thread_key:'t1',hard_stop:true}],
 OutboundContactLedger:[{id:'l1',target_key:'target1',source_message_id:'private-provider',source_thread_id:'private-thread',normalized_email:'private@example.test',suppression_state:'hard'},{id:'l2',target_key:'missing-target',source_message_id:'private-provider',touch_state:'held'}],
 OutboundTargetIdentity:[{id:'i1',target_key:'target1',state:'active',emails_json:'["private@example.test"]'}],
 RecoveryOutreachLedger:[{id:'r1',provider_message_id:'private-provider'}],RecoveryTargetIdentity:[{id:'ri1',target_key:'target1'}]};
 return {schema:'evercraft.migration.base44-commercial-history.v1',read_only:true,observed_at:at,sources:Object.entries(SOURCE_ENTITIES).map(([entity_name,app_id])=>({entity_name,app_id,count:rows[entity_name].length,rows:rows[entity_name],limit:500,skip:0,listing_exhausted:true}))};
}
test('exact links, contradictions, missing identities and overlapping provider receipts remain distinct',()=>{
 const r=reviewLegacyCommercialHistory(fixture(),{now});
 assert.deepEqual(r.receipts,{linked_unambiguous:1,orphaned:1,without_link:1,conflicting_or_partial_links:1,distinct_receipt_keys:4,legacy_payment_verified_labels:1});
 assert.equal(r.contact.missing_active_identity_targets,1);assert.equal(r.contact.duplicate_provider_id_groups,1);
 assert.equal(r.contact.recovery_provider_id_overlap,1);assert.equal(r.contact.thread_hard_stops,1);
 assert.equal(r.preservation.legacy_written_global_default_days,7);
 assert.equal(r.verified_cash_usd,null);assert.equal(r.send_authority,false);
 assert.ok(!JSON.stringify(r).includes('private-provider'));assert.ok(!JSON.stringify(r).includes('private@example.test'));
});
test('missing, capped, mismatched or duplicate source evidence is held',()=>{
 for(const mutate of [s=>s.sources.pop(),s=>s.sources[0].limit=2,s=>s.sources[0].count++,s=>s.sources[0].app_id='other',s=>s.sources[0].listing_exhausted=false,s=>s.sources[0].rows[1].id='p1',s=>s.observed_at='2027-01-01T00:00:00Z']){
  const s=fixture();mutate(s);assert.throws(()=>reviewLegacyCommercialHistory(s,{now}),/evidence_hold/);
 }
});
test('conflicting or partial prospect links cannot masquerade as linked',()=>{
 const s=fixture();const rows=s.sources.find(x=>x.entity_name==='RevenueReceipt').rows;
 rows[0].prospect_key='absent';const r=reviewLegacyCommercialHistory(s,{now});
 assert.equal(r.receipts.linked_unambiguous,0);assert.equal(r.receipts.conflicting_or_partial_links,2);
});
test('private file review is read-only and rejects permissive paths',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'legacy-review-'));
 try{
  const file=path.join(dir,'snapshot.json'),bytes=JSON.stringify(fixture());
  fs.writeFileSync(file,bytes,{mode:0o600});
  const r=readLegacyCommercialHistory({file,now});assert.ok(r.source_fingerprint.startsWith('sha256:'));
  assert.equal(fs.readFileSync(file,'utf8'),bytes);
  fs.chmodSync(file,0o644);assert.throws(()=>readLegacyCommercialHistory({file,now}),/evidence_hold/);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
