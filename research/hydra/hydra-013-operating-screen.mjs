// HYDRA-013: offline operating point selection with sampled observation rounding uncertainty.
// Uses prior HYDRA-012 weather transcription; no new observations or equipment measurements.
import {screen,observations} from './hydra-012-observation-coil.mjs';
function optimize(row,config,{settings,maxKWhPerKg,minKg,roundingF=0.5}){
 if(!Array.isArray(settings)||settings.length===0||settings.length>100||!settings.every(t=>Number.isFinite(t)&&t>=0&&t<=45)||!Number.isFinite(maxKWhPerKg)||maxKWhPerKg<=0||!Number.isFinite(minKg)||minKg<=0||!Number.isFinite(roundingF)||roundingF<0||roundingF>1)throw RangeError("invalid optimization envelope");
 // Evaluate nominal and four corners of assumed independent rounding uncertainty. Not a probabilistic confidence interval.
 const perturb=[row,...[-roundingF,roundingF].flatMap(dt=>[-roundingF,roundingF].map(dd=>({...row,tempF:row.tempF+dt,dewF:row.dewF+dd})))];
 const candidates=[...new Set(settings)].sort((a,b)=>a-b).map(coilC=>{
  const results=perturb.map(p=>p.dewF>p.tempF?{status:"held_ambiguous_saturation"}:screen(p,{...config,coilC}));
  if(results.some(r=>r.status!=="observation_forced_simulation"))return {coilC,status:"held_input_or_model_range"};
  const nominal=results[0],minYield=Math.min(...results.map(r=>r.condensedKg)),worst=results.some(r=>r.kWhPerKg===null)?null:Math.max(...results.map(r=>r.kWhPerKg));
  const feasible=minYield>=minKg&&worst!==null&&worst<=maxKWhPerKg;
  return {coilC,status:feasible?"feasible":"rejected_threshold",nominalKg:nominal.condensedKg,nominalKWh:nominal.energyKWh,minYieldKg:minYield,worstKWhPerKg:worst};
 });
 const feasible=candidates.filter(r=>r.status==="feasible").sort((a,b)=>b.minYieldKg-a.minYieldKg||a.worstKWhPerKg-b.worstKWhPerKg||a.coilC-b.coilC);
 return {utc:row.utc,status:feasible.length?"candidate_run":"off_no_feasible_point",selected:feasible[0]??null,nominalKg:feasible[0]?.nominalKg??0,nominalKWh:feasible[0]?.nominalKWh??0,candidates,classification:"offline discrete operating point screen; maximize minimum sampled yield subject to worst sampled intensity and minimum yield; no physical control authority; off assumes zero incremental energy; uncertainty samples not validated bounds",physicalValidation:false,potabilityAuthority:false};
}

function aggregate(rows,config,policy){
 if(!Array.isArray(rows)||!rows.length||rows.some((r,i)=>!r||!Number.isFinite(Date.parse(r.utc))||(i>0&&Date.parse(r.utc)<=Date.parse(rows[i-1].utc))))throw RangeError("timestamps must be valid unique and strictly ordered");
 const decisions=rows.map(r=>optimize(r,config,policy)),kg=decisions.reduce((s,r)=>s+r.nominalKg,0),kWh=decisions.reduce((s,r)=>s+r.nominalKWh,0);
 return {decisions,kg,kWh,kWhPerKg:kg>0?kWh/kg:null,active:decisions.filter(r=>r.selected).length,off:decisions.filter(r=>!r.selected).length,observationCount:rows.length};
}

function proof(){
 const config={p:98,volumeM3:1000,bypass:.2,cop:2.5,pressureDropPa:150,fanEfficiency:.6,auxKWh:.1};
 const policy={settings:[1,1.5,2,2.5,3,3.5,4],maxKWhPerKg:2,minKg:.1,roundingF:.5};
 const rows=observations.rows,robust=aggregate(rows,config,policy),nominal=aggregate(rows,config,{...policy,roundingF:0}),strict=aggregate(rows,config,{...policy,maxKWhPerKg:.01}),relaxed=aggregate(rows,config,{...policy,maxKWhPerKg:10});
 const fixed=rows.map(r=>screen(r,{...config,coilC:1})),fixedKg=fixed.reduce((s,r)=>s+r.condensedKg,0),fixedKWh=fixed.reduce((s,r)=>s+r.energyKWh,0),checks=[];
 const check=(n,p)=>{checks.push({name:n,pass:!!p});if(!p)throw Error(n)},near=(a,b,t=1e-9)=>Math.abs(a-b)<t;
 check("every observation screened",robust.decisions.length===4);
 check("strict policy switches off",strict.active===0&&strict.kg===0&&strict.kWh===0&&strict.kWhPerKg===null);
 check("relaxed policy accepts all",relaxed.active===4);
 check("robust choices satisfy sampled thresholds",robust.decisions.every(d=>!d.selected||d.selected.minYieldKg>=policy.minKg&&d.selected.worstKWhPerKg<=policy.maxKWhPerKg));
 check("maximin objective",robust.decisions.every(d=>!d.selected||d.candidates.filter(c=>c.status==="feasible").every(c=>c.minYieldKg<=d.selected.minYieldKg)));
 check("robust feasible set subset of nominal",robust.decisions.every((d,i)=>d.candidates.filter(c=>c.status==="feasible").every(c=>nominal.decisions[i].candidates.find(n=>n.coilC===c.coilC).status==="feasible")));
 check("uncertainty never increases active count",robust.active<=nominal.active);
 check("off has no modeled incremental energy",robust.decisions.filter(d=>!d.selected).every(d=>d.nominalKWh===0&&d.nominalKg===0));
 check("weighted intensity uses totals",robust.kg===0?robust.kWhPerKg===null:near(robust.kWhPerKg,robust.kWh/robust.kg));
 check("relaxed recovery no greater than fixed coldest coil",relaxed.kg<=fixedKg+1e-9);
 check("coldest setting preferred by yield in relaxed case",relaxed.decisions.every(d=>d.selected.coilC===1));
 check("duplicate settings deduplicated",optimize(rows[0],config,{...policy,settings:[1,1,2]}).candidates.length===2);
 check("all rejected settings explicitly preserved",robust.decisions.every(d=>d.candidates.length===7));
 check("no potable or operational authority",robust.decisions.every(d=>!d.potabilityAuthority&&!d.physicalValidation));
 for(const [n,fn] of [["empty grid",()=>optimize(rows[0],config,{...policy,settings:[]})],["invalid threshold",()=>optimize(rows[0],config,{...policy,maxKWhPerKg:0})],["invalid uncertainty",()=>optimize(rows[0],config,{...policy,roundingF:-1})],["duplicate timestamps",()=>aggregate([rows[0],rows[0]],config,policy)],["unsorted timestamps",()=>aggregate([...rows].reverse(),config,policy)]]){let ok=false;try{fn()}catch(e){ok=e instanceof RangeError}check(n,ok)}
 return {checks,policy,config,robust,nominal,strict,relaxed,fixed:{kg:fixedKg,kWh:fixedKWh,kWhPerKg:fixedKWh/fixedKg},classification:"observation-forced hypothetical operation only"};
}
export {optimize,aggregate,proof};
if(typeof process!=='undefined'&&process.argv[1]?.endsWith('hydra-013-operating-screen.mjs'))console.log(JSON.stringify(proof(),null,2));
