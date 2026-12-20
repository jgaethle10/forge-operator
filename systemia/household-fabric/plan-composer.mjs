import { rankOpportunities } from './engine.mjs';

const clean = (value) => String(value ?? '').trim();

function minutesFor(row) {
  return Math.max(0, Number(row.travel_minutes ?? 0)) + Math.max(0, Number(row.action_minutes ?? 0));
}

function keysFor(row) {
  const benefitKey = clean(row.benefit_key);
  const exclusiveGroup = clean(row.exclusive_group);
  return [
    ...(benefitKey ? ['benefit:' + benefitKey] : []),
    ...(exclusiveGroup ? ['exclusive:' + exclusiveGroup] : []),
  ];
}

export function composeHouseholdPlan(rawOpportunities, options = {}) {
  const ranked = rankOpportunities(rawOpportunities, options);
  const maxActions = Number(options.max_actions ?? 8);
  const maxMinutes = options.max_total_minutes == null ? Number.POSITIVE_INFINITY : Number(options.max_total_minutes);
  if (!Number.isSafeInteger(maxActions) || maxActions < 0 || maxActions > 100 ||
      (options.max_total_minutes != null && (!Number.isFinite(maxMinutes) || maxMinutes < 0))) {
    throw Error('invalid_household_plan_budget');
  }

  const chosen = [];
  const alternatives = [];
  const occupied = new Map();
  let usedMinutes = 0;

  for (const row of ranked) {
    const keys = keysFor(row);
    const key = keys.find(k => occupied.has(k));
    const minutes = minutesFor(row);

    if (!Number.isFinite(minutes) || !Number.isSafeInteger(row.value.net_value_cents) ||
        row.eligibility !== 'verified' || !['observed','public','licensed'].includes(row.evidence_state) ||
        Date.parse(row.observed_at) > +(options.now instanceof Date ? options.now : new Date(options.now ?? Date.now()))) {
      alternatives.push({opportunity_id:row.id,alternative_to:null,reason:'evidence_or_eligibility_review_required',net_value_cents:null});
      continue;
    }
    if (key) {
      alternatives.push({
        opportunity_id: row.id,
        alternative_to: occupied.get(key),
        reason: key.startsWith('benefit:') ? 'duplicate_benefit' : 'mutually_exclusive',
        net_value_cents: row.value.net_value_cents,
      });
      continue;
    }

    if (chosen.length >= maxActions) {
      alternatives.push({
        opportunity_id: row.id,
        alternative_to: null,
        reason: 'action_limit',
        net_value_cents: row.value.net_value_cents,
      });
      continue;
    }

    if (usedMinutes + minutes > maxMinutes) {
      alternatives.push({
        opportunity_id: row.id,
        alternative_to: null,
        reason: 'time_budget',
        net_value_cents: row.value.net_value_cents,
      });
      continue;
    }

    chosen.push(row);
    usedMinutes += minutes;
    for (const k of keys) occupied.set(k, row.id);
  }

  const identified = ranked.reduce((acc, row) => {
    if (row.value_basis === 'earn') acc.earn_cents += Math.max(0, row.value.net_value_cents);
    else acc.keep_cents += Math.max(0, row.value.net_value_cents);
    return acc;
  }, { keep_cents: 0, earn_cents: 0 });

  const capturable = chosen.reduce((acc, row) => {
    if (row.value_basis === 'earn') acc.earn_cents += Math.max(0, row.value.net_value_cents);
    else acc.keep_cents += Math.max(0, row.value.net_value_cents);
    return acc;
  }, { keep_cents: 0, earn_cents: 0 });

  return {
    schema: 'systemia.household-fabric.plan.v1',
    generated_at: (options.now instanceof Date ? options.now : new Date(options.now ?? Date.now())).toISOString(),
    geography: options.geography ?? null,
    plan_constraints: {
      max_actions: maxActions,
      max_total_minutes: Number.isFinite(maxMinutes) ? maxMinutes : null,
    },
    metrics: {
      identified_money_kept_cents: identified.keep_cents,
      identified_money_earned_cents: identified.earn_cents,
      planned_money_kept_cents: capturable.keep_cents,
      planned_money_earned_cents: capturable.earn_cents,
      planned_minutes: usedMinutes,
      opportunities_identified: ranked.length,
      actions_selected: chosen.length,
      alternatives_preserved: alternatives.length,
    },
    actions: chosen,
    alternatives,
    guardrails: {
      mutually_exclusive_value_double_counted: false,
      duplicate_benefit_double_counted: false,
      alternatives_hidden: false,
      actual_savings_verified: false,
      actual_earnings_verified: false,
      inputs_independently_verified: false,
    },
  };
}
