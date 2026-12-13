// HYDRA-001A: historical source arithmetic and illustrative single-store water budget.
// Units: acre-feet per monthly step. Pumping precedes linear release by assumption.
// Not a calibrated basin model; no withdrawals, allocations, or safety decisions.
const source = {
  "areaSqMi": 6207,
  "predevelopmentIn": 11.9,
  "developedIn": 15.6,
  "period": "Water years 1950–2003; developed conditions include a 1995–2004 land-use composite",
  "sources": [
    "https://pubs.usgs.gov/sir/2009/5152/",
    "https://pubs.usgs.gov/sir/2007/5007/section6.html",
    "https://pubs.usgs.gov/sir/2011/5155/"
  ],
  "classification": "historical modeled potential recharge; not measured actual aquifer inflow"
};

function depthToVolume(depthIn,areaSqMi) {
  if (![depthIn,areaSqMi].every(v=>Number.isFinite(v)&&v>=0)) throw new RangeError("nonnegative finite depth and area required");
  return depthIn*areaSqMi*640/12;
}

function balance({initialStorage,months,releaseFraction}) {
  if (!Number.isFinite(initialStorage)||initialStorage<0||!Number.isFinite(releaseFraction)||releaseFraction<0||releaseFraction>1||!Array.isArray(months)) throw new RangeError("invalid model configuration");
  let storage=initialStorage;
  return months.map(({recharge,pumpDemand},i)=>{
    if (![recharge,pumpDemand].every(v=>Number.isFinite(v)&&v>=0)) throw new RangeError("invalid or missing monthly forcing");
    const start=storage, available=start+recharge, pumped=Math.min(available,pumpDemand), unmet=pumpDemand-pumped, discharge=(available-pumped)*releaseFraction;
    storage=available-pumped-discharge;
    return {month:i+1,start,recharge,pumpDemand,pumped,unmet,discharge,storage,residual:start+recharge-pumped-discharge-storage};
  });
}

function runProof(){
  const checks=[];
  const check=(name,pass)=>{checks.push({name,pass:!!pass});if(!pass)throw new Error(name)};
  const near=(a,b,tol=1e-8)=>Math.abs(a-b)<=tol;
  const natural=depthToVolume(source.predevelopmentIn,source.areaSqMi);
  const developed=depthToVolume(source.developedIn,source.areaSqMi);
  check("acre-inch conversion",near(depthToVolume(12,1),640));
  check("USGS rounded natural volume within 2%",Math.abs(natural-3900000)/3900000<0.02);
  check("USGS rounded developed volume within 2%",Math.abs(developed-5200000)/5200000<0.02);
  const opts={initialStorage:1000,releaseFraction:0.1};
  const months=Array.from({length:12},()=>({recharge:100,pumpDemand:60}));
  const base=balance({...opts,months});
  const dry=balance({...opts,months:months.map(m=>({...m,recharge:m.recharge*0.7}))});
  const zero=balance({initialStorage:0,releaseFraction:0.1,months:[{recharge:0,pumpDemand:50}]})[0];
  check("monthly conservation",base.every(r=>near(r.residual,0)));
  check("annual conservation",near(opts.initialStorage+base.reduce((s,r)=>s+r.recharge-r.pumped-r.discharge,0),base[11].storage));
  check("no negative storage",dry.every(r=>r.storage>=0));
  check("drought sensitivity",dry[11].storage<base[11].storage);
  check("unmet demand reported",zero.unmet===50&&zero.pumped===0&&zero.storage===0);
  check("no-release control",balance({initialStorage:10,releaseFraction:0,months:[{recharge:2,pumpDemand:1}]})[0].storage===11);
  check("zero-forcing control",balance({initialStorage:0,releaseFraction:0,months:[{recharge:0,pumpDemand:0}]})[0].storage===0);
  for(const [name,invalid] of [["missing forcing",{recharge:null,pumpDemand:0}],["negative forcing",{recharge:-1,pumpDemand:0}],["nonfinite forcing",{recharge:Infinity,pumpDemand:0}]]){
    let rejected=false;try{balance({...opts,months:[invalid]})}catch(e){rejected=e instanceof RangeError}check(name+" rejected",rejected);
  }
  return {classification:"historical source arithmetic plus synthetic numerical proof; NOT calibrated or independently validated",checks,naturalAcreFt:natural,developedAcreFt:developed,relativeIncrease:developed/natural-1,syntheticBaselineFinalStorage:base[11].storage,syntheticDryFinalStorage:dry[11].storage,maxResidual:Math.max(...base.map(r=>Math.abs(r.residual)))};
}

export {source,depthToVolume,balance,runProof};
console.log(JSON.stringify(runProof(),null,2));
