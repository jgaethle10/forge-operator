import test from 'node:test';
import assert from 'node:assert/strict';
import {fixtureContributionId} from './contribution-attribution.mjs';
import {planFixtureContributionNotices as plan} from './contribution-notices.mjs';
function fixture(){
 const contributions=['a','b'].map(k=>{
  const identity={project:'fixture-project',contributor:'fixture-'+k,artifact_sha256:k.repeat(64)};
  return {id:fixtureContributionId(identity),...identity,review_ref:'review-'+k,state:'fixture_human_accepted'};
 });
 const release={project:'fixture-project',id:'release-1',manifest_sha256:'c'.repeat(64),state:'fixture_release_reviewed',included:contributions.map(c=>({contribution:c.id,artifact_sha256:c.artifact_sha256}))};
 const agreements=contributions.map((c,i)=>({id:'agreement-'+i,contributor:c.contributor,contribution:c.id,release:release.id,from:'2026-01-01',through:'2026-12-31',bps:i?500:1000,state:'fixture_accepted_terms'}));
 const event=(id,kind,line,amount_cents)=>({id,kind,line,release:release.id,release_manifest_sha256:release.manifest_sha256,currency:'usd',date:'2026-12-03',amount_cents});
 const initial={mode:'synthetic_fixture_only',release,contributions,agreements,events:[]};
 const sold={...initial,events:[event('sale-1','sale','line-1',10000)]};
 const refunded={...sold,events:[...sold.events,event('refund-1','refund','line-1',3000)]};
 return {initial,sold,refunded};
}
test('reviewed adoption and first eligible sale produce individually scoped non-routable fixture drafts',()=>{
 const {initial,sold}=fixture();
 const adopted=plan({current:initial});assert.equal(adopted.drafts.length,2);assert.ok(adopted.drafts.every(d=>d.kind==='release_linked'));
 const r=plan({previous:initial,current:sold});assert.equal(r.state,'fixture_planned');assert.equal(r.drafts.length,2);
 assert.equal(new Set(r.drafts.map(d=>d.dedupe_key)).size,2);
 for(const d of r.drafts){
  assert.equal(d.kind,'first_eligible_sale');assert.equal(d.dispatch_authorized,false);
  assert.equal(Object.hasOwn(d.relay_template,'recipient_ids'),false);assert.equal(Object.hasOwn(d.relay_template,'title'),false);
  assert.equal(Object.hasOwn(d.relay_template,'body'),false);
  assert.match(d.relay_template.title_preview,/Simulation only/);
  assert.doesNotMatch(JSON.stringify(d.relay_template),/fixture-[ab]|10000|agreement-/);
 }
 assert.deepEqual(plan({previous:initial,current:sold}),r);
});
test('unchanged snapshots and exact receipt replays produce no drafts; refunds create update candidates',()=>{
 const {sold,refunded}=fixture();
 const r=plan({previous:sold,current:refunded});assert.ok(r.drafts.every(d=>d.kind==='earnings_adjusted'));assert.equal(r.drafts.length,2);
 assert.equal(plan({previous:refunded,current:refunded}).drafts.length,0);
 const replay={...refunded,events:[...refunded.events,refunded.events[0]]};
 const unchanged=plan({previous:refunded,current:replay});
 assert.equal(unchanged.drafts.length,0);assert.equal(unchanged.checkpoint_sha256,r.checkpoint_sha256);
});
test('rewritten history, changed terms, conflicting receipts and live inputs hold without notices',()=>{
 const {initial,sold,refunded}=fixture();
 const changed={...sold,agreements:sold.agreements.map((a,i)=>({...a,bps:i?600:1000}))};
 const conflicting={...sold,events:[...sold.events,{...sold.events[0],amount_cents:1}]};
 for(const [reason,previous,current] of [
 ['receipt_history_rewritten',refunded,sold],
 ['attribution_revision_requires_review',sold,changed],
 ['current_conflicting_event_replay',initial,conflicting],
 ['current_simulation_only',initial,{...sold,mode:'live'}],
 ]){const r=plan({previous,current});assert.equal(r.state,'held');assert.equal(r.reason,reason);assert.equal(r.dispatch_authorized,false);assert.deepEqual(r.drafts,[])}
});
test('contributor outside the sale agreement period does not receive a first sale notice',()=>{
 const {initial,sold}=fixture();
 const terms=initial.agreements.map((a,i)=>i?{...a,through:'2026-11-30'}:a);
 const r=plan({previous:{...initial,agreements:terms},current:{...sold,agreements:terms}});
 assert.equal(r.drafts.length,1);assert.equal(r.drafts[0].fixture_contributor,'fixture-a');
});
