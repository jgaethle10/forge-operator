import {simulate} from './local-resilience-model.mjs';
// All places and business relationships are illustrative, not observed Yakima data.
export const nodes=Object.freeze([
 {id:'households',label:'Neighborhood',x:-12,z:12},{id:'chain',label:'Chain retailer',x:4,z:4},
 {id:'independent',label:'Independent shops',x:-4,z:4},{id:'payroll',label:'Local households',x:-12,z:-4},
 {id:'suppliers',label:'Local suppliers',x:-4,z:-12},{id:'outside',label:'Outside region',x:28,z:4}
]);
const portion=(c,b)=>Number(BigInt(c)*BigInt(b)/10000n);
export function buildTownScenario(input){
 const model=simulate(input),s=model.scenario,chain=model.initialCents-s.redirectedCents;
 const chainLocal=portion(chain,input.chainBps),independentLocal=portion(s.redirectedCents,input.localBps);
 const routes=[
 {id:'purchase-chain',from:'households',to:'chain',cents:chain,stage:0},
 {id:'purchase-independent',from:'households',to:'independent',cents:s.redirectedCents,stage:0},
 {id:'chain-local',from:'chain',to:'payroll',cents:chainLocal,stage:1},
 {id:'independent-local',from:'independent',to:'suppliers',cents:independentLocal,stage:1},
 {id:'chain-outside',from:'chain',to:'outside',cents:chain-chainLocal,stage:1},
 {id:'independent-outside',from:'independent',to:'outside',cents:s.redirectedCents-independentLocal,stage:1}
 ];
 return {schema:'evercraft.local-resilience.town-scenario.v1',evidenceState:'modeled',model,nodes,routes,rounds:s.steps,publicationAuthority:false,observedGeography:false,routeAllocationNote:'Illustrative aggregate local destinations, not measured supplier or payroll shares.'};
}
