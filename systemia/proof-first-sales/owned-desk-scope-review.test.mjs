import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reviewDeskSnapshot} from './owned-desk-scope-review.mjs';
const portfolio={schema:'evercraft.saban.scoped-portfolio-review.v1',review_only:true,candidates:[{source:'machine_offer',key:'findmypart-paid-hunt-v1',name:'FindMyPart'},{source:'machine_offer',key:'audit-center-website-audit-machine-v1',name:'Audit'}]};
const painIndex={entries:[{kind:'machine_offer',public_id:'findmypart-paid-hunt-v1',pain_phrases:['discontinued replacement part'],outputs:'Parts sourcing review'},{kind:'machine_offer',public_id:'audit-center-website-audit-machine-v1',pain_phrases:['technical SEO'],outputs:'SEO audit'}]};
const options={portfolio,painIndex,now:new Date('2026-11-29T01:00:00Z')};
test('reported desk problem yields a lookup, not buyer demand; prior contact and commitments remain held',()=>{
 const r=reviewDeskSnapshot({opportunities:[{id:'1',pain:'Need a discontinued replacement part',status:'sent',contact:'private@example.test'},{id:'2',pain:'Need technical SEO',unfulfilled_commitment:true},{id:'3',pain:'Need technical SEO',opted_out:true},{id:'4',pain:'Need technical SEO',followup:'2026-11-28'}]},options);
 assert.deepEqual(r.rows.map(x=>x.action),['suppression_review','prior_commitment_review','reconcile_prior_outreach','verify_original_problem_and_scope']);
 assert.equal(r.counts.scope_lookup_matches,2);assert.equal(r.counts.findmypart_matches,1);
 assert.ok(r.rows.every(x=>!x.buyer_qualified&&!x.contact_authorized&&!x.original_evidence_verified));
 assert.ok(!JSON.stringify(r).includes('private@example.test'));assert.ok(!JSON.stringify(r).includes('Need technical SEO'));
});
test('duplicate ids, closed and malformed records do not promote; unknown payload fails closed',()=>{
 const r=reviewDeskSnapshot([{id:'same',pain:'Need technical SEO'},{id:'same',pain:'Need technical SEO'},{id:'closed',status:'won',pain:'Need technical SEO'},null,{id:'!'}],options);
 assert.equal(r.counts.duplicate_rows_held,2);assert.equal(r.counts.invalid,2);assert.equal(r.rows[0].action,'closed_review');assert.equal(r.counts.scope_lookup_matches,0);
 assert.throws(()=>reviewDeskSnapshot({unknown:[]},options));
});
