import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyContribution } from './qualification.mjs';
const now=Date.parse('2026-12-06T05:00:00Z');
const base={sourceUrl:'https://example.org/issues/1',policyUrl:'https://example.org/policy',checkedAt:'2026-12-06T04:00:00Z',open:true,unclaimed:true,noCompetingPR:true,eligible:true,noFee:true,rightsCleared:true,deliveryVerified:true,isolatedWorkspace:true,aiPolicy:'assisted_allowed',maintainerApproved:true,fundingVerified:true,amountMinor:10000,currency:'USD',fundingUrl:'https://example.org/funding',payoutTermsVerified:true};
test('complete evidence still yields review only',()=>{const r=classifyContribution(base,now);assert.equal(r.state,'review_candidate');assert.equal(r.externalActionAuthorized,false);assert.equal(r.paymentVerified,false);});
for(const [name,patch,reason] of [
 ['duplicate',{noCompetingPR:false},'availability_unverified'],
 ['claimed',{unclaimed:false},'availability_unverified'],
 ['unknown assignment',{unclaimed:undefined},'availability_unverified'],
 ['AI prohibition',{aiPolicy:'human_only'},'ai_policy_restricted_or_unknown'],
 ['AI unknown',{aiPolicy:undefined},'ai_policy_restricted_or_unknown'],
 ['maintainer pending',{maintainerApproved:false},'maintainer_approval_missing'],
 ['unfunded',{fundingVerified:false},'funding_or_payout_unverified'],
 ['unknown terms',{payoutTermsVerified:false},'funding_or_payout_unverified'],
 ['stale',{checkedAt:'2026-12-04T00:00:00Z'},'stale_or_missing_verification'],
 ['expired',{deadline:'2026-12-05T00:00:00Z'},'deadline_invalid_or_passed'],
 ['fee',{noFee:false},'eligibility_cost_or_rights_unverified'],
 ['private source risk',{rightsCleared:false},'eligibility_cost_or_rights_unverified'],
 ['no isolation',{isolatedWorkspace:false},'delivery_or_isolation_unverified'],
 ['invalid amount',{amountMinor:0},'funding_or_payout_unverified'],
 ['no policy URL',{policyUrl:''},'source_or_policy_missing']
])test(name,()=>{const r=classifyContribution({...base,...patch},now);assert.equal(r.state,'hold');assert.ok(r.reasons.includes(reason));assert.equal(r.externalActionAuthorized,false);});
