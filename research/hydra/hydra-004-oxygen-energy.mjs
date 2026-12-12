// HYDRA-004: solar/biological oxygen budget and hydraulic energy screen. All rates are assumed, no field prediction. Constant conditions per interval; no oxygen-limited kinetics. Sources: https://www.usgs.gov/publications/dissolved-oxygen-chapter-6 ; https://www.epa.gov/caddis/dissolved-oxygen . Saturation equation reused from HYDRA-001BC (freshwater 1 atm).
function saturation(t){
 if(!Number.isFinite(t)||t<0||t>40)throw RangeError("freshwater reference range 0–40 C");
 const T=t+273.15;return Math.exp(-139.34411+157570.1/T-66423080/T**2+1.2438e10/T**3-8.621949e11/T**4);
}

function oxygenStep({initial,sat,k,production,demand,hours}){
 if(![initial,sat,k,production,demand,hours].every(v=>Number.isFinite(v)&&v>=0))throw RangeError("nonnegative finite inputs required");
 const net=production-demand, a=k===0?hours:-Math.expm1(-k*hours)/k;
 const end=initial+(k*(sat-initial)+net)*a;
 // Fail closed instead of inventing biological kinetics below zero.
 if(end<0)return {status:"oxygen_depletion_model_limit",end:null,unconstrainedEnd:end};
 const gasTransfer=end-initial-net*hours;
 return {status:"simulated",end,production:production*hours,demand:demand*hours,gasTransfer,residual:end-initial-production*hours+demand*hours-gasTransfer};
}

function day({temperature,initial,k,lightHours,production,demand}){
 if(!Number.isFinite(lightHours)||lightHours<0||lightHours>24)throw RangeError("daylight must be 0–24 h");
 const sat=saturation(temperature),sun=oxygenStep({initial,sat,k,production,demand,hours:lightHours});
 if(sun.end===null)return {sat,sun,night:null,status:sun.status};
 const night=oxygenStep({initial:sun.end,sat,k,production:0,demand,hours:24-lightHours});
 return {sat,sun,night,status:night.status};
}

function hydraulic({flowLMin,pressureKPa,efficiency,hours,volumeL,initial,sat,k}){
 if(![flowLMin,pressureKPa,hours,volumeL,initial,sat,k].every(v=>Number.isFinite(v)&&v>=0)||volumeL<=0||!Number.isFinite(efficiency)||efficiency<=0||efficiency>1)throw RangeError("invalid hydraulics");
 if(flowLMin===0&&k>0)throw RangeError("pump-only scenario cannot assign transfer to stopped flow");
 const watts=flowLMin/60000*pressureKPa*1000/efficiency,energyKWh=watts*hours/1000;
 const result=oxygenStep({initial,sat,k,production:0,demand:0,hours});
 const oxygenGainKg=(result.end-initial)*volumeL/1e6;
 return {watts,energyKWh,oxygenGainKg,kgPerKWh:energyKWh>0?oxygenGainKg/energyKWh:null,end:result.end,classification:"assumed recirculation/transfer; excludes ancillary loads; no geometry prediction"};
}

function proof(){
 const checks=[],check=(name,pass)=>{checks.push({name,pass:!!pass});if(!pass)throw Error(name)};
 const near=(a,b)=>Math.abs(a-b)<1e-9;
 const opts={temperature:20,initial:7,k:0.15,lightHours:12,production:0.4,demand:0.3};
 const baseline=day(opts),warm=day({...opts,temperature:30}),shade=day({...opts,production:0.1}),highDemand=day({...opts,demand:0.6});
 check("oxygen closure daytime",near(baseline.sun.residual,0));
 check("oxygen closure nighttime",near(baseline.night.residual,0));
 check("daytime production increases oxygen",baseline.sun.end>shade.sun.end);
 check("warming reduces final oxygen",warm.night.end<baseline.night.end);
 check("increased demand lowers final oxygen",highDemand.night.end<baseline.night.end);
 check("zero exchange linear balance",near(oxygenStep({initial:5,sat:9,k:0,production:0.4,demand:0.2,hours:2}).end,5.4));
 check("depletion fails closed",oxygenStep({initial:1,sat:9,k:0,production:0,demand:2,hours:1}).end===null);
 check("equilibrium null",near(oxygenStep({initial:9,sat:9,k:1,production:0,demand:0,hours:2}).end,9));
 check("zero duration null",near(oxygenStep({initial:3,sat:9,k:1,production:1,demand:2,hours:0}).end,3));
 check("dark-only day",near(day({...opts,lightHours:0}).sun.end,opts.initial));
 const h={flowLMin:20,pressureKPa:15,efficiency:0.6,hours:2,volumeL:100,initial:2,sat:saturation(20),k:0.5};
 const straight=hydraulic(h),higherLoss=hydraulic({...h,pressureKPa:30}),higherTransfer=hydraulic({...h,pressureKPa:30,k:2});
 check("known hydraulic power",near(straight.watts,8.333333333333333));
 check("same transfer same oxygen",near(straight.end,higherLoss.end));
 check("double pressure halves efficiency",near(straight.kgPerKWh/2,higherLoss.kgPerKWh));
 check("faster exchange increases oxygen",higherTransfer.end>straight.end);
 check("more oxygen need not improve energy efficiency",higherTransfer.kgPerKWh<straight.kgPerKWh);
 check("zero work ratio undefined",hydraulic({...h,pressureKPa:0}).kgPerKWh===null);
 for(const [name,f] of [["negative demand",()=>day({...opts,demand:-1})],["missing temperature",()=>day({...opts,temperature:null})],["invalid daylight",()=>day({...opts,lightHours:25})],["invalid pump efficiency",()=>hydraulic({...h,efficiency:1.1})],["stopped flow",()=>hydraulic({...h,flowLMin:0})]]){let ok=false;try{f()}catch(e){ok=e instanceof RangeError}check(name,ok)}
 return {checks,baseline,warm,shade,highDemand,straight,higherLoss,higherTransfer,classification:"synthetic scenario and numerical checks only",physicalValidation:false,potabilityAuthority:false};
}
export {saturation,oxygenStep,day,hydraulic,proof};
if(typeof process!=='undefined'&&process.argv[1]?.endsWith('hydra-004-oxygen-energy.mjs'))console.log(JSON.stringify(proof(),null,2));
