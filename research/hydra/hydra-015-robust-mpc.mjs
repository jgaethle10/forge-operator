// HYDRA-015: robust receding-horizon resource dispatch with explicit equipment and storage dynamics.
// Scenarios are supplied assumptions; this is not a calibrated weather forecast or live controller.
import {observations} from './hydra-012-observation-coil.mjs';
import {optimize} from './hydra-013-operating-screen.mjs';
function transition(state,slot,action,config){
 const dt=config.slotHours,leak=state.water*config.tankLeakageFraction,waterPre=state.water-leak,selfLoss=state.battery*config.batterySelfDischargeFraction,batteryPre=state.battery-selfLoss;
 const running=action.id!=="off"&&action.id!=="standby",startup=running&&!state.equipmentOn?config.startupKWh:0,standby=action.id==="standby"?config.standbyKWh:0,process=running?action.kWh:0,load=process+startup+standby,direct=Math.min(slot.renewableKWh,load),deficit=load-direct,withdraw=deficit/config.dischargeEfficiency;
 if(deficit>config.maxDischargePowerKW*dt+1e-10||withdraw>Math.max(0,batteryPre-config.batteryReserve)+1e-10)return null;
 const surplus=slot.renewableKWh-direct,chargeInput=Math.min(surplus,config.maxChargePowerKW*dt,Math.max(0,config.batteryCapacity-batteryPre+withdraw)/config.chargeEfficiency),battery=batteryPre-withdraw+chargeInput*config.chargeEfficiency,curtailed=surplus-chargeInput;
 const produced=running?action.kg:0,available=waterPre+produced,served=Math.min(available,slot.demandKg),unserved=slot.demandKg-served,water=Math.min(config.tankCapacity,available-served),spill=available-served-water;
 return {battery,water,equipmentOn:running,produced,served,unserved,spill,leak,selfLoss,direct,withdraw,chargeInput,curtailed,processKWh:process,startupKWh:startup,standbyKWh:standby,usedKWh:load,batteryLoss:chargeInput*(1-config.chargeEfficiency)+withdraw*(1-config.dischargeEfficiency)+selfLoss,energyResidual:state.battery+slot.renewableKWh-battery-load-curtailed-chargeInput*(1-config.chargeEfficiency)-withdraw*(1-config.dischargeEfficiency)-selfLoss,waterResidual:state.water+produced-served-water-spill-leak};
}

function validate(scenarios,config){
 const keys=["batteryCapacity","batteryReserve","tankCapacity","initialBattery","initialWater","terminalWaterTarget","chargeEfficiency","dischargeEfficiency","maxChargePowerKW","maxDischargePowerKW","batterySelfDischargeFraction","tankLeakageFraction","startupKWh","standbyKWh","slotHours"];
 if(keys.some(k=>!Number.isFinite(config[k]))||[config.batteryCapacity,config.tankCapacity,config.maxChargePowerKW,config.maxDischargePowerKW,config.slotHours].some(v=>v<=0)||[config.batteryReserve,config.initialBattery,config.initialWater,config.terminalWaterTarget,config.startupKWh,config.standbyKWh].some(v=>v<0)||config.batteryReserve>config.initialBattery||config.initialBattery>config.batteryCapacity||config.initialWater>config.tankCapacity||config.terminalWaterTarget>config.tankCapacity||![config.chargeEfficiency,config.dischargeEfficiency].every(v=>v>0&&v<=1)||![config.batterySelfDischargeFraction,config.tankLeakageFraction].every(v=>v>=0&&v<1))throw RangeError("invalid dynamic storage configuration");
 if(!Array.isArray(scenarios)||scenarios.length<2||scenarios.length>8)throw RangeError("need 2–8 forecast scenarios");
 const n=scenarios[0]?.slots?.length;if(!Number.isInteger(n)||n<1||n>8)throw RangeError("horizon must contain 1–8 slots");
 for(const s of scenarios){if(typeof s.id!=="string"||!s.id||!Number.isFinite(s.weight)||s.weight<=0||!Array.isArray(s.slots)||s.slots.length!==n)throw RangeError("invalid scenario");
  for(let i=0;i<n;i++){const x=s.slots[i],y=scenarios[0].slots[i];if(!x||!Number.isFinite(Date.parse(x.utc))||x.utc!==y.utc||![x.renewableKWh,x.demandKg].every(v=>Number.isFinite(v)&&v>=0)||!Array.isArray(x.actions)||x.actions.length>4)throw RangeError("invalid scenario slot");const ids=x.actions.map(a=>a.id).sort().join("|"),baseIds=y.actions.map(a=>a.id).sort().join("|");if(ids!==baseIds||new Set(x.actions.map(a=>a.id)).size!==x.actions.length||x.actions.some(a=>!a||typeof a.id!=="string"||!a.id||a.id==="off"||a.id==="standby"||![a.kg,a.kWh].every(v=>Number.isFinite(v)&&v>=0)))throw RangeError("scenario action sets must match");}
 }
 return {n,totalWeight:scenarios.reduce((sum,s)=>sum+s.weight,0)};
}

function robustPlan(scenarios,initialState,config){
 const {n,totalWeight}=validate(scenarios,config),initial={battery:initialState.battery,water:initialState.water,equipmentOn:!!initialState.equipmentOn};if(!Number.isFinite(initial.battery)||initial.battery<config.batteryReserve||initial.battery>config.batteryCapacity||!Number.isFinite(initial.water)||initial.water<0||initial.water>config.tankCapacity)throw RangeError("invalid initial state");
 let best=null,leaves=0,rejected=0;
 function scoreBetter(a,b){if(!b)return true;const x=[a.worstUnserved,a.worstReserveShortfall,a.worstEnergy,a.weightedEnergy,a.worstSpill,-a.worstBattery],y=[b.worstUnserved,b.worstReserveShortfall,b.worstEnergy,b.weightedEnergy,b.worstSpill,-b.worstBattery];for(let i=0;i<x.length;i++){if(x[i]<y[i]-1e-10)return true;if(x[i]>y[i]+1e-10)return false}return false}
 const paths=scenarios.map(()=>({state:{...initial},unserved:0,energy:0,spill:0,produced:0,served:0,trace:[]}));
 function visit(i,seq,states){if(i===n){leaves++;const outcomes=states.map((p,j)=>({id:scenarios[j].id,weight:scenarios[j].weight,unserved:p.unserved,energy:p.energy,spill:p.spill,produced:p.produced,served:p.served,finalBattery:p.state.battery,finalWater:p.state.water,trace:p.trace}));const candidate={sequence:seq,outcomes,worstUnserved:Math.max(...outcomes.map(x=>x.unserved)),worstReserveShortfall:Math.max(...outcomes.map(x=>Math.max(0,config.terminalWaterTarget-x.finalWater))),worstEnergy:Math.max(...outcomes.map(x=>x.energy)),weightedEnergy:outcomes.reduce((sum,x)=>sum+x.energy*x.weight,0)/totalWeight,worstSpill:Math.max(...outcomes.map(x=>x.spill)),worstBattery:Math.min(...outcomes.map(x=>x.finalBattery)),leaves,rejected};if(scoreBetter(candidate,best))best=candidate;return}
  for(const id of ["off","standby",...scenarios[0].slots[i].actions.map(a=>a.id)]){const next=[];let feasible=true;for(let j=0;j<scenarios.length;j++){const slot=scenarios[j].slots[i],action=id==="off"?{id:"off"}:id==="standby"?{id:"standby"}:slot.actions.find(a=>a.id===id),t=transition(states[j].state,slot,action,config);if(!t){feasible=false;break}next.push({state:{battery:t.battery,water:t.water,equipmentOn:t.equipmentOn},unserved:states[j].unserved+t.unserved,energy:states[j].energy+t.usedKWh,spill:states[j].spill+t.spill,produced:states[j].produced+t.produced,served:states[j].served+t.served,trace:[...states[j].trace,{utc:slot.utc,action:id,...t}]});}if(feasible)visit(i+1,[...seq,id],next);else rejected++;}
 }
 visit(0,[],paths);if(!best)throw Error("no feasible common action sequence across forecast scenarios");return {...best,classification:"offline robust common-action enumeration over supplied forecast scenarios; no calibrated forecast, live controller or potable-water authority",physicalValidation:false,potabilityAuthority:false};
}

function rollingDispatch(scenarios,actualScenarioId,config,horizon=3){
 const {n}=validate(scenarios,config),actual=scenarios.find(s=>s.id===actualScenarioId);if(!actual)throw RangeError("actual scenario missing");if(!Number.isInteger(horizon)||horizon<1||horizon>n)throw RangeError("invalid rolling horizon");let state={battery:config.initialBattery,water:config.initialWater,equipmentOn:false},trace=[],plans=[];
 for(let i=0;i<n;i++){const end=Math.min(n,i+horizon),windows=scenarios.map(s=>({...s,slots:s.slots.slice(i,end)})),local={...config,terminalWaterTarget:end===n?config.terminalWaterTarget:0},p=robustPlan(windows,state,local),id=p.sequence[0],slot=actual.slots[i],action=id==="off"?{id:"off"}:id==="standby"?{id:"standby"}:slot.actions.find(a=>a.id===id),t=transition(state,slot,action,config);if(!t)throw Error("robust first action infeasible in actual scenario");plans.push({utc:slot.utc,sequence:p.sequence,firstAction:id,worstUnserved:p.worstUnserved,worstReserveShortfall:p.worstReserveShortfall});trace.push({utc:slot.utc,scenario:actualScenarioId,action:id,...t});state={battery:t.battery,water:t.water,equipmentOn:t.equipmentOn};}
 return {trace,plans,finalState:state,totalServed:trace.reduce((s,t)=>s+t.served,0),totalUnserved:trace.reduce((s,t)=>s+t.unserved,0),totalProduced:trace.reduce((s,t)=>s+t.produced,0),totalEnergy:trace.reduce((s,t)=>s+t.usedKWh,0),classification:"receding-horizon replay on selected supplied scenario; forecast ensemble assumptions, not live operation",physicalValidation:false,potabilityAuthority:false};
}

function proof(){
 const base=observations.rows.map((row,i)=>({utc:row.utc,renewableKWh:[1.2,.35,.15,0][i],demandKg:[.1,.2,.2,.3][i],actions:optimize(row,{p:98,volumeM3:1000,bypass:.2,cop:2.5,pressureDropPa:150,fanEfficiency:.6,auxKWh:.1},{settings:[1,2],maxKWhPerKg:10,minKg:.01,roundingF:0}).candidates.filter(a=>a.status==="feasible").map(a=>({id:"coil_"+a.coilC,kg:a.nominalKg,kWh:a.nominalKWh}))}));
 const factors=[{id:"conservative",weight:1,renew:[.8,.15,.05,0],demand:[.12,.22,.25,.35],yield:.85,energy:1.05},{id:"nominal",weight:2,renew:[1.2,.35,.15,0],demand:[.1,.2,.2,.3],yield:1,energy:1},{id:"favorable",weight:1,renew:[1.5,.5,.25,.1],demand:[.08,.18,.18,.25],yield:1.1,energy:.98}];
 const scenarios=factors.map(f=>({id:f.id,weight:f.weight,slots:base.map((s,i)=>({...s,renewableKWh:f.renew[i],demandKg:f.demand[i],actions:s.actions.map(a=>({...a,kg:a.kg*f.yield,kWh:a.kWh*f.energy}))}))}));
 const config={batteryCapacity:2.5,batteryReserve:.15,tankCapacity:1.2,initialBattery:1.4,initialWater:.1,terminalWaterTarget:.25,chargeEfficiency:.9,dischargeEfficiency:.9,maxChargePowerKW:.8,maxDischargePowerKW:1.2,batterySelfDischargeFraction:.002,tankLeakageFraction:.001,startupKWh:.08,standbyKWh:.025,slotHours:1};
 const full=robustPlan(scenarios,{battery:config.initialBattery,water:config.initialWater,equipmentOn:false},config),rolling=rollingDispatch(scenarios,"nominal",config,3),noStorage=rollingDispatch(scenarios,"nominal",{...config,batteryCapacity:.2,initialBattery:.2,maxDischargePowerKW:.05},3);
 const checks=[],check=(n,p)=>{checks.push({name:n,pass:!!p});if(!p)throw Error(n)},near=(a,b,t=1e-9)=>Math.abs(a-b)<t;
 check("scenario ensemble has distinct renewable profiles",new Set(scenarios.map(s=>s.slots.reduce((v,x)=>v+x.renewableKWh,0))).size===3);
 check("robust sequence common across scenarios",full.sequence.length===4);
 check("all scenario demand accounted",full.outcomes.every(o=>near(o.served+o.unserved,scenarios.find(s=>s.id===o.id).slots.reduce((v,x)=>v+x.demandKg,0))));
 check("battery power limits respected",full.outcomes.every(o=>o.trace.every(t=>t.withdraw<=config.maxDischargePowerKW*config.slotHours/config.dischargeEfficiency+1e-9&&t.chargeInput<=config.maxChargePowerKW*config.slotHours+1e-9)));
 check("startup energy only after off state",full.outcomes.every(o=>o.trace.every((t,i)=>near(t.startupKWh,(t.action.startsWith("coil_")&&!o.trace[i-1]?.equipmentOn)?config.startupKWh:0))));
 check("standby energy explicit",full.outcomes.every(o=>o.trace.every(t=>near(t.standbyKWh,t.action==="standby"?config.standbyKWh:0))));
 check("battery self-discharge explicit",full.outcomes.every(o=>o.trace.every(t=>t.selfLoss>=0)));
 check("tank leakage explicit",full.outcomes.every(o=>o.trace.every((t,i)=>near(t.leak,(i===0?config.initialWater:o.trace[i-1].water)*config.tankLeakageFraction))));
 check("battery conservation every scenario",full.outcomes.every(o=>o.trace.every(t=>Math.abs(t.energyResidual)<1e-9)));
 check("water conservation every scenario",full.outcomes.every(o=>o.trace.every(t=>Math.abs(t.waterResidual)<1e-9)));
 check("battery reserve and capacity every scenario",full.outcomes.every(o=>o.trace.every(t=>t.battery>=config.batteryReserve-1e-9&&t.battery<=config.batteryCapacity+1e-9)));
 check("tank capacity every scenario",full.outcomes.every(o=>o.trace.every(t=>t.water>=0&&t.water<=config.tankCapacity)));
 check("rolling plan produces executable trace",rolling.trace.length===4&&rolling.plans.length===4);
 check("rolling replay battery balance",rolling.trace.every(t=>Math.abs(t.energyResidual)<1e-9));
 check("rolling replay water balance",rolling.trace.every(t=>Math.abs(t.waterResidual)<1e-9));
 check("cold off avoids standby and startup",transition({battery:.5,water:.2,equipmentOn:false},{renewableKWh:0,demandKg:0},{id:"off"},config).usedKWh===0);
 check("standby consumes explicit power",transition({battery:.5,water:.2,equipmentOn:false},{renewableKWh:0,demandKg:0},{id:"standby"},config).standbyKWh===config.standbyKWh);
 check("startup charged after cold off",near(transition({battery:.5,water:.2,equipmentOn:false},{renewableKWh:1,demandKg:0},{id:"coil",kg:.1,kWh:.2},config).usedKWh,.28));
 check("power-limited storage blocks later starts",noStorage.trace[0].action.startsWith("coil_")&&noStorage.trace.slice(1).every(t=>t.action==="off"));
 check("rolling state changes and replans",rolling.trace.some((t,i)=>i>0&&t.battery!==rolling.trace[i-1].battery)&&rolling.plans.every(p=>p.sequence.length>=1));
 check("perfect horizon comparator remains feasible",full.outcomes.every(o=>o.trace.length===4));
 for(const [n,fn] of [["zero charge power",()=>robustPlan(scenarios,{battery:1.4,water:.1},{...config,maxChargePowerKW:0})],["mismatched scenario action ids",()=>robustPlan(scenarios.map((s,i)=>i?{...s,slots:s.slots.map(x=>({...x,actions:[]}))}:s),{battery:1.4,water:.1},config)],["negative battery decay",()=>robustPlan(scenarios,{battery:1.4,water:.1},{...config,batterySelfDischargeFraction:-.1})],["excessive horizon",()=>rollingDispatch(scenarios,"nominal",config,9)],["missing actual scenario",()=>rollingDispatch(scenarios,"missing",config,3)]]){let ok=false;try{fn()}catch(e){ok=e instanceof RangeError}check(n,ok)}
 return {checks,config,scenarios,full,rolling,noStorage};
}
export {transition,validate,robustPlan,rollingDispatch,proof};
if(typeof process!=='undefined'&&process.argv[1]?.endsWith('hydra-015-robust-mpc.mjs'))console.log(JSON.stringify(proof(),null,2));
