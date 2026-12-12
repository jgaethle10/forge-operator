// HYDRA-012: finite bypass and observed-weather forcing pilot. Source: https://bigladdersoftware.com/epx/docs/25-1/engineering-reference/coils.html (bypass concept; not EnergyPlus implementation). Pressure 98 kPa assumed, not sea level pressure or altimeter setting. No equipment or water safety validation.
import {air,cool,saturationKPa} from './hydra-011-condensation.mjs';
const observations={
  "station": "KYKM / YKM",
  "date": "2026-11-25",
  "source": "https://mesonet.agron.iastate.edu/sites/obhistory.php?network=WA_ASOS&station=YKM",
  "description": "Four manually transcribed routine hourly airport observations, displayed rounded Fahrenheit; source page dated November 25 2026; no complete archive or raw response checksum.",
  "rows": [
    {
      "utc": "2026-11-25T20:53:00Z",
      "tempF": 43,
      "dewF": 36
    },
    {
      "utc": "2026-11-25T21:53:00Z",
      "tempF": 44,
      "dewF": 37
    },
    {
      "utc": "2026-11-25T22:53:00Z",
      "tempF": 44,
      "dewF": 36
    },
    {
      "utc": "2026-11-25T23:53:00Z",
      "tempF": 44,
      "dewF": 38
    }
  ]
};
function coil({t,rh,p,coilC,volumeM3,bypass,cop,pressureDropPa,fanEfficiency,auxKWh=0}){
 if(!Number.isFinite(bypass)||bypass<0||bypass>1||!Number.isFinite(volumeM3)||volumeM3<0||!Number.isFinite(pressureDropPa)||pressureDropPa<0||!Number.isFinite(fanEfficiency)||fanEfficiency<=0||fanEfficiency>1||!Number.isFinite(auxKWh)||auxKWh<0)throw RangeError("invalid coil assumptions");
 const a=air({t,rh,p}),fraction=1-bypass,treated=cool({t,rh,p,outletC:coilC,volumeM3:volumeM3*fraction,cop});
 const mass=volumeM3/a.v,wOut=bypass*a.w+fraction*treated.wOut,fanKWh=volumeM3*pressureDropPa/(fanEfficiency*3600000);
 const energyKWh=treated.compressorKWh+fanKWh+auxKWh;
 return {condensedKg:treated.condensedKg,energyKWh,fanKWh,coolingKWh:treated.coolingKWh,compressorKWh:treated.compressorKWh,waterResidualKg:mass*(a.w-wOut)-treated.condensedKg,kWhPerKg:treated.condensedKg>0?energyKWh/treated.condensedKg:null,wOut,classification:"hypothetical treated and bypass air streams, no postmix condensation modeled; bypass and COP assumed, not inferred from geometry; fan pressure drop imposed",potabilityAuthority:false};
}

function screen(row,config){
 if(!row||!Number.isFinite(row.tempF)||!Number.isFinite(row.dewF)||row.dewF>row.tempF||!Number.isFinite(Date.parse(row.utc)))throw RangeError("invalid observation");
 const t=(row.tempF-32)*5/9,dew=(row.dewF-32)*5/9;
 if(t<0||t>45||dew<0||config.coilC>t)return {status:"held_outside_liquid_cooling_model",utc:row.utc};
 const rh=saturationKPa(dew)/saturationKPa(t),out=coil({...config,t,rh});
 return {status:"observation_forced_simulation",utc:row.utc,t,dew,rh,...out};
}

function proof(){
 const config={p:98,coilC:1,volumeM3:1000,bypass:.2,cop:2.5,pressureDropPa:150,fanEfficiency:.6,auxKWh:.1};
 const rows=observations.rows.map(r=>screen(r,config)),warm=observations.rows.map(r=>screen(r,{...config,coilC:4})),intermediate=observations.rows.map(r=>screen(r,{...config,coilC:3}));
 const x={...config,t:30,rh:.6,coilC:10},base=coil(x),ideal=coil({...x,bypass:0}),full=coil({...x,bypass:1}),checks=[];
 const check=(n,p)=>{checks.push({name:n,pass:!!p});if(!p)throw Error(n)},near=(a,b,t=1e-9)=>Math.abs(a-b)<t;
 check("all four observed inputs evaluated",rows.every(r=>r.status==="observation_forced_simulation"));
 check("observations strictly ordered",observations.rows.every((r,i)=>!i||Date.parse(r.utc)>Date.parse(observations.rows[i-1].utc)));
 check("observation dewpoint inversion",rows.every(r=>near(air({t:r.t,rh:r.rh,p:config.p}).dewPointC,r.dew)));
 check("water balance",[...rows,base,ideal,full].every(r=>near(r.waterResidualKg,0)));
 check("bypass reduces recovery proportionally",near(base.condensedKg,.8*ideal.condensedKg));
 check("bypass reduces compressor load",near(base.compressorKWh,.8*ideal.compressorKWh));
 check("full bypass no water",full.condensedKg===0&&full.kWhPerKg===null);
 check("fan energy persists full bypass",near(full.energyKWh,full.fanKWh+x.auxKWh));
 check("pressure loss power identity",near(base.fanKWh,1000*150/(.6*3600000)));
 check("zero pressure fan null",coil({...x,pressureDropPa:0}).fanKWh===0);
 check("zero volume yields zero water",coil({...x,volumeM3:0}).condensedKg===0);
 check("four-degree coil above all four dewpoints",warm.every(r=>r.condensedKg===0));
 check("three-degree threshold retains last observation yield",intermediate.slice(0,3).every(r=>r.condensedKg===0)&&intermediate[3].condensedKg>0);
 check("one-degree coil positive on all four observations",rows.every(r=>r.condensedKg>0));
 check("lower fan efficiency increases energy",coil({...x,fanEfficiency:.3}).energyKWh>base.energyKWh);
 check("subfreezing input held",screen({...observations.rows[0],tempF:30,dewF:28},config).status.startsWith("held"));
 check("no water safety authority",rows.every(r=>!r.potabilityAuthority));
 for(const [n,f] of [["missing dewpoint",()=>screen({...observations.rows[0],dewF:null},config)],["invalid dewpoint",()=>screen({...observations.rows[0],dewF:60},config)],["bad bypass",()=>coil({...x,bypass:1.1})],["bad fan efficiency",()=>coil({...x,fanEfficiency:0})]]){let ok=false;try{f()}catch(e){ok=e instanceof RangeError}check(n,ok)}
 return {checks,config,rows,warm,intermediate,base,ideal,full,physicalValidation:false};
}
export {observations,coil,screen,proof};
if(typeof process!=='undefined'&&process.argv[1]?.endsWith('hydra-012-observation-coil.mjs'))console.log(JSON.stringify(proof(),null,2));
