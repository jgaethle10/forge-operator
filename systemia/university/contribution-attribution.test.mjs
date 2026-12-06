import test from 'node:test';
import assert from 'node:assert/strict';
import {fixtureContributionId,evaluateBoundContributionScenario as evaluate} from './contribution-attribution.mjs';
const digest=x=>x.repeat(64);
const contribution=(contributor,artifact_sha256,review_ref)=>{
 const identity={project:'fixture-product',contributor,artifact_sha256};
 return {id:fixtureContributionId(identity),...identity,review_ref,state:'fixture_human_accepted'};
};
function fixture(){
 const contributions=[contribution('fixture-a',digest('a'),'review-a'),contribution('fixture-b',digest('b'),'review-b')];
 const release={project:'fixture-product',id:'fixture-release-1',manifest_sha256:digest('c'),state:'fixture_release_reviewed',included:contributions.map(c=>({contribution:c.id,artifact_sha256:c.artifact_sha256}))};
 const agreements=contributions.map((c,i)=>({id:'agreement-'+i,contributor:c.contributor,contribution:c.id,release:release.id,from:'2026-01-01',through:'2026-12-31',bps:i===0?1000:500,state:'fixture_accepted_terms'}));
 const event=(id,kind,line,amount_cents)=>({id,kind,line,release:release.id,release_manifest_sha256:release.manifest_sha256,currency:'usd',date:'2026-12-03',amount_cents});
 return {mode:'synthetic_fixture_only',release,contributions,agreements,events:[event('sale1','sale','line1',10000),event('sale2','sale','line2',20000),event('refund1','refund','line1',3000)]};
}
test('contribution identity is stable and binds exact artifact, contributor and project',()=>{
 const x=fixture().contributions[0];
 assert.equal(fixtureContributionId(x),x.id);
 assert.notEqual(fixtureContributionId({...x,artifact_sha256:digest('d')}),x.id);
 assert.notEqual(fixtureContributionId({...x,contributor:'fixture-other'}),x.id);
 assert.notEqual(fixtureContributionId({...x,project:'other-project'}),x.id);
 assert.throws(()=>fixtureContributionId({...x,artifact_sha256:'not-a-digest'}));
});
test('reviewed release, contribution and agreement bindings survive input order and produce exact fixture shares',()=>{
 const x=fixture(),r=evaluate(x);
 assert.equal(r.state,'calculated_fixture');assert.equal(r.linked_contributions,2);
 assert.equal(r.result.rows[0].net_share_cents,2700);assert.equal(r.result.rows[1].net_share_cents,1350);
 assert.equal(r.payout_authorized,false);
 x.contributions.reverse();x.agreements.reverse();x.release.included.reverse();
 assert.equal(evaluate(x).attribution_sha256,r.attribution_sha256);
 x.agreements[0].bps=600;
 assert.notEqual(evaluate(x).attribution_sha256,r.attribution_sha256);
});
test('holds missing acceptance, mismatched artifacts, release evidence, identity and agreements',()=>{
 for(const [reason,mutate] of [
 ['unaccepted_contribution',x=>x.contributions[0].state='attempted'],
 ['identity_or_review_collision',x=>x.contributions[0].id='forged'],
 ['identity_or_review_collision',x=>x.contributions[1].review_ref=x.contributions[0].review_ref],
 ['release_artifact_mismatch',x=>x.release.included[0].artifact_sha256=digest('f')],
 ['unlinked_accepted_contribution',x=>x.release.included.pop()],
 ['agreement_attribution_mismatch',x=>x.agreements[0].contributor='fixture-other'],
 ['missing_contribution_terms',x=>x.agreements.pop()],
 ['settlement_release_mismatch',x=>x.events[0].release_manifest_sha256=digest('e')],
 ['simulation_only',x=>x.mode='live'],
 ['conflicting_event_replay',x=>x.events.push({...x.events[0],amount_cents:42})],
 ]){const x=fixture();mutate(x);const r=evaluate(x);assert.equal(r.state,'held');assert.equal(r.reason,reason);assert.equal(r.payout_authorized,false);assert.equal(Object.hasOwn(r,'result'),false)}
});
