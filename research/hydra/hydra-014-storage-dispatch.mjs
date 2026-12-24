// HYDRA-014: finite-horizon renewable/battery/tank dispatch screen; assumed PV and nonpotable demand, prior weather fixture. No grid, startup, power limit, standby, leakage, disinfection, or live control.
import {observations} from './hydra-012-observation-coil.mjs';
import {optimize} from './hydra-013-operating-screen.mjs';
function transition(state,slot,action,config){
 const {batteryCapacity,batteryReserve,tankCapacity,chargeEfficiency,dischargeEfficiency}=config;
 const direct=Math.min(slot.renewableKWh,action.kWh),deficit=action.kWh-direct,withdraw=deficit/dischargeEfficiency;
 if(withdraw>Math.max(0,state.battery-batteryReserve)+1e-10)return null;
 const surplus=slot.renewableKWh-direct,chargeInput=Math.min(surplus,Math.max(0,batteryCapacity-state.battery+withdraw)/chargeEfficiency);
 const battery=state.battery-withdraw+chargeInput*chargeEfficiency,curtailed=surplus-chargeInput;
 // Production and initial storage serve a modeled nonpotable demand before remaining inventory is stored.
 const available=state.water+action.kg,served=Math.min(available,slot.demandKg),unserved=slot.demandKg-served,water=Math.min(tankCapacity,available-served),spill=available-served-water;
 return {battery,water,served,unserved,spill,curtailed,chargeInput,withdraw,direct,batteryLoss:chargeInput*(1-chargeEfficiency)+withdraw*(1-dischargeEfficiency),energyResidual:state.battery+slot.renewableKWh-battery-action.kWh-curtailed-chargeInput*(1-chargeEfficiency)-withdraw*(1-dischargeEfficiency),waterResidual:available-served-water-spill};
}

function plan(slots,config){
 const {batteryCapacity,batteryReserve,tankCapacity,chargeEfficiency,dischargeEfficiency,initialBattery,initialWater,terminalWaterTarget}=config;
 if(![batteryCapacity,batteryReserve,tankCapacity,initialBattery,initialWater,terminalWaterTarget].every(v=>Number.isFinite(v)&&v>=0)||batteryReserve>initialBattery||initialBattery>batteryCapacity||initialWater>tankCapacity||terminalWaterTarget>tankCapacity||![chargeEfficiency,dischargeEfficiency].every(v=>Number.isFinite(v)&&v>0&&v<=1))throw RangeError("invalid storage configuration");
 if(!Array.isArray(slots)||!slots.length||slots.length>12||slots.some((s,i)=>!s||!Number.isFinite(Date.parse(s.utc))||(i&&Date.parse(s.utc)<=Date.parse(slots[i-1].utc))||![s.renewableKWh,s.demandKg].every(v=>Number.isFinite(v)&&v>=0)||!Array.isArray(s.actions)||s.actions.length>4||s.actions.some(a=>!a||typeof a.id!=="string"||a.id==="off"||!Number.isFinite(a.kg)||a.kg<=0||!Number.isFinite(a.kWh)||a.kWh<=0)||new Set(s.actions.map(a=>a.id)).size!==s.actions.length))throw RangeError("invalid slots or actions");
 if(slots.reduce((n,s)=>n*(1+s.actions.length),1)>200000)throw RangeError("enumeration cap");
 let best=null,leaves=0,rejected=0;
 function better(x,y){if(!y)return true;const xs=[x.unserved,x.reserveShortfall,x.energy,x.spill,-x.battery],ys=[y.unserved,y.reserveShortfall,y.energy,y.spill,-y.battery];for(let i=0;i<xs.length;i++){if(xs[i]<ys[i]-1e-10)return true;if(xs[i]>ys[i]+1e-10)return false}return false}
 function visit(i,state,trace,totals){
 if(i===slots.length){leaves++;const candidate={...state,...totals,reserveShortfall:Math.max(0,terminalWaterTarget-state.water),trace};if(better(candidate,best))best=candidate;return}
 const slot=slots[i];for(const action of [{id:"off",kg:0,kWh:0},...slot.actions]){
 const t=transition(state,slot,action,config);if(!t){rejected++;continue}
 visit(i+1,{battery:t.battery,water:t.water},[...trace,{utc:slot.utc,action:action.id,producedKg:action.kg,usedKWh:action.kWh,...t}],{unserved:totals.unserved+t.unserved,served:totals.served+t.served,energy:totals.energy+action.kWh,produced:totals.produced+action.kg,spill:totals.spill+t.spill,curtailed:totals.curtailed+t.curtailed,batteryLoss:totals.batteryLoss+t.batteryLoss});
 }}
 visit(0,{battery:initialBattery,water:initialWater},[],{unserved:0,served:0,energy:0,produced:0,spill:0,curtailed:0,batteryLoss:0});
 return {...best,leaves,rejected,classification:"offline perfect-foresight enumeration of assumed slots, nonpotable inventory only; not a hardware controller, actual PV forecast or safe-water supply",potabilityAuthority:false,physicalValidation:false};
}

function proof(){
 const equipment={p:98,volumeM3:1000,bypass:.2,cop:2.5,pressureDropPa:150,fanEfficiency:.6,auxKWh:.1};
 const renewable=[1.2,.35,.15,0],demand=[.1,.2,.2,.3];
 const slots=observations.rows.map((row,i)=>({utc:row.utc,renewableKWh:renewable[i],demandKg:demand[i],actions:optimize(row,equipment,{settings:[1,2],maxKWhPerKg:10,minKg:.01,roundingF:0}).candidates.filter(a=>a.status==="feasible").map(a=>({id:"coil_"+a.coilC,kg:a.nominalKg,kWh:a.nominalKWh}))}));
 const config={batteryCapacity:1.5,batteryReserve:.2,tankCapacity:1,initialBattery:.5,initialWater:.1,terminalWaterTarget:.2,chargeEfficiency:.9,dischargeEfficiency:.9};
 const base=plan(slots,config),none=plan(slots.map(s=>({...s,renewableKWh:0})),{...config,initialBattery:.2}),more=plan(slots.map(s=>({...s,renewableKWh:s.renewableKWh+1})),config),noStore=plan(slots,{...config,batteryCapacity:.2,initialBattery:.2});
 const checks=[],check=(n,p)=>{checks.push({name:n,pass:!!p});if(!p)throw Error(n)},near=(a,b,t=1e-9)=>Math.abs(a-b)<t;
 check("all slots traced",base.trace.length===slots.length);
 check("energy closure",base.trace.every(t=>near(t.energyResidual,0)));
 check("water closure",base.trace.every(t=>near(t.waterResidual,0)));
 check("battery reserve maintained",base.trace.every(t=>t.battery>=config.batteryReserve-1e-9&&t.battery<=config.batteryCapacity+1e-9));
 check("water capacity maintained",base.trace.every(t=>t.water>=0&&t.water<=config.tankCapacity));
 check("demand accounting",near(base.served+base.unserved,demand.reduce((a,b)=>a+b,0)));
 check("whole horizon energy accounting",near(config.initialBattery+renewable.reduce((a,b)=>a+b,0),base.battery+base.energy+base.curtailed+base.batteryLoss));
 check("whole horizon water accounting",near(config.initialWater+base.produced,base.served+base.water+base.spill));
 check("no energy no production",none.produced===0&&none.trace.every(t=>t.action==="off"));
 check("additional renewable does not increase unmet demand in this fixture",more.unserved<=base.unserved+1e-9);
 check("storage improves or matches service in this fixture",base.unserved<=noStore.unserved+1e-9);
 check("reserve shortfall explicit",near(base.reserveShortfall,Math.max(0,config.terminalWaterTarget-base.water)));
 check("enumeration explores alternatives",base.leaves>1&&base.rejected>0);
 check("deterministic result",JSON.stringify(base)===JSON.stringify(plan(slots,config)));
 check("no safety authority",!base.potabilityAuthority&&!base.physicalValidation);
 const spill=transition({battery:.5,water:1},{renewableKWh:2,demandKg:0},{kg:.5,kWh:.1},config);
 check("tank overflow explicit",near(spill.spill,.5));
 check("battery curtailment explicit",spill.curtailed>0);
 for(const [n,f] of [["bad efficiency",()=>plan(slots,{...config,chargeEfficiency:0})],["invalid reserve",()=>plan(slots,{...config,batteryReserve:2})],["duplicate slots",()=>plan([slots[0],slots[0]],config)],["negative demand",()=>plan([{...slots[0],demandKg:-1}],config)],["off action reserved",()=>plan([{...slots[0],actions:[{id:"off",kg:1,kWh:1}]}],config)]]){let ok=false;try{f()}catch(e){ok=e instanceof RangeError}check(n,ok)}
 return {checks,slots,config,base,none,more,noStore};
}
export {transition,plan,proof};
if(typeof process!=='undefined'&&process.argv[1]?.endsWith('hydra-014-storage-dispatch.mjs'))console.log(JSON.stringify(proof(),null,2));
