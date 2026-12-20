import assert from 'node:assert/strict';
import test from 'node:test';
import { composeHouseholdPlan } from './plan-composer.mjs';

const now = new Date('2026-09-27T16:00:00-07:00');

const base = {
  category: 'fuel',
  evidence_state: 'observed',
  confidence: 1,
  eligibility: 'verified',
  observed_at: '2026-09-27T15:30:00-07:00',
  source_url: 'https://example.com/fuel',
  distance_miles: 0,
};

test('does not double-count mutually exclusive fuel choices', () => {
  const plan = composeHouseholdPlan([
    {
      ...base,
      id: 'fuel-a',
      title: 'Fuel A',
      gross_savings_cents: 700,
      exclusive_group: 'fuel:regular:today',
    },
    {
      ...base,
      id: 'fuel-b',
      title: 'Fuel B',
      gross_savings_cents: 500,
      source_url: 'https://example.com/fuel-b',
      exclusive_group: 'fuel:regular:today',
    },
  ], { now, mileage_cost_cents: 0 });

  assert.equal(plan.metrics.identified_money_kept_cents, 1200);
  assert.equal(plan.metrics.planned_money_kept_cents, 700);
  assert.equal(plan.actions.length, 1);
  assert.equal(plan.alternatives.length, 1);
  assert.equal(plan.alternatives[0].reason, 'mutually_exclusive');
});

test('deduplicates one underlying benefit surfaced by multiple sources', () => {
  const plan = composeHouseholdPlan([
    {
      ...base,
      id: 'rebate-official',
      title: 'Utility rebate',
      category: 'rebate',
      gross_savings_cents: 10000,
      source_url: 'https://example.gov/rebate',
      benefit_key: 'utility:heat-pump:2026',
    },
    {
      ...base,
      id: 'rebate-partner',
      title: 'Same utility rebate',
      category: 'rebate',
      gross_savings_cents: 10000,
      source_url: 'https://partner.example/rebate',
      benefit_key: 'utility:heat-pump:2026',
    },
  ], { now, mileage_cost_cents: 0 });

  assert.equal(plan.metrics.identified_money_kept_cents, 20000);
  assert.equal(plan.metrics.planned_money_kept_cents, 10000);
  assert.equal(plan.alternatives[0].reason, 'duplicate_benefit');
});

test('time budget preserves rejected opportunities as alternatives', () => {
  const plan = composeHouseholdPlan([
    {
      ...base,
      id: 'quick',
      title: 'Quick action',
      category: 'retail',
      gross_savings_cents: 500,
      travel_minutes: 5,
      action_minutes: 5,
    },
    {
      ...base,
      id: 'long',
      title: 'Long action',
      category: 'retail',
      gross_savings_cents: 400,
      source_url: 'https://example.com/long',
      travel_minutes: 40,
      action_minutes: 30,
    },
  ], { now, mileage_cost_cents: 0, max_total_minutes: 30 });

  assert.equal(plan.actions.length, 1);
  assert.equal(plan.actions[0].id, 'quick');
  assert.equal(plan.alternatives[0].reason, 'time_budget');
  assert.equal(plan.guardrails.alternatives_hidden, false);
});


test('both benefit and exclusive-group constraints are enforced simultaneously',()=>{
 const a={...base,id:'a',title:'Primary',gross_savings_cents:900,benefit_key:'benefit-a',exclusive_group:'purchase'};
 const b={...base,id:'b',title:'Different source',gross_savings_cents:800,benefit_key:'benefit-a',exclusive_group:'other'};
 const c={...base,id:'c',title:'Alternative purchase',gross_savings_cents:700,benefit_key:'benefit-c',exclusive_group:'purchase'};
 const p=composeHouseholdPlan([a,b,c],{now,mileage_cost_cents:0});
 assert.deepEqual(p.actions.map(x=>x.id),['a']);
 assert.equal(p.metrics.planned_money_kept_cents,900);
 assert.deepEqual(p.alternatives.map(x=>x.reason),['duplicate_benefit','mutually_exclusive']);
 assert.equal(p.guardrails.actual_savings_verified,false);
});
test('uncertain eligibility and modeled value stay in review, not the planned total',()=>{
 const p=composeHouseholdPlan([
  {...base,id:'a',title:'Unknown eligibility',eligibility:'unknown',gross_savings_cents:1000},
  {...base,id:'b',title:'Modeled',evidence_state:'modeled',gross_savings_cents:900},
  {...base,id:'c',title:'Observed candidate',gross_savings_cents:400}
 ],{now,mileage_cost_cents:0});
 assert.equal(p.metrics.planned_money_kept_cents,400);
 assert.equal(p.alternatives.length,2);
 assert.ok(p.alternatives.every(x=>x.reason==='evidence_or_eligibility_review_required'));
});
test('zero action budget remains zero and malformed budgets are rejected',()=>{
 const rows=[{...base,id:'a',title:'One',gross_savings_cents:500}];
 assert.equal(composeHouseholdPlan(rows,{now,max_actions:0}).actions.length,0);
 assert.throws(()=>composeHouseholdPlan(rows,{now,max_actions:1.5}),/invalid_household_plan_budget/);
 assert.throws(()=>composeHouseholdPlan(rows,{now,max_total_minutes:'unknown'}),/invalid_household_plan_budget/);
});
