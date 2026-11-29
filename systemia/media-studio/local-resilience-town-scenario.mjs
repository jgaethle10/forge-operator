import {simulate} from './local-resilience-model.mjs';
// A renderer-neutral town scenario, not observed economic data or a surveyed map.
export function buildTownScenario(input){
 const model=simulate(input);
 const routes=[
  {id:'chain-local',from:'chain',to:'local-payroll-and-suppliers',cents:model.scenario.firstRetainedCents-Number(BigInt(model.scenario.redirectedCents)*BigInt(input.localBps)/10000n)},
  {id:'independent-local',from:'independent',to:'local-payroll-and-suppliers',cents:Number(BigInt(model.scenario.redirectedCents)*BigInt(input.localBps)/10000n)},
  {id:'initial-outside',from:'initial-purchase',to:'outside-region',cents:model.initialCents-model.scenario.firstRetainedCents},
  ...model.scenario.steps.map(s=>({id:'round-'+s.round,from:'local-receipts',to:'local-respending',cents:s.remainingCents,leakageCents:s.leakageCents}))
 ];
 return {schema:'evercraft.local-resilience.town-scenario.v1',evidenceState:'modeled',model,routes,publicationAuthority:false,observedGeography:false};
}
