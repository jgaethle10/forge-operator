// HYDRA-010 solar-only energy equivalent and batch evaporation/mineral inventory screen.
// FAO 56 https://www.fao.org/4/X0490E/x0490e07.htm Box 8, 2.45 MJ/kg approximate latent heat. Chemistry evaluated separately at 25 C.
import {speciate,precipitation} from './hydra-009-charge-speciation.mjs';
function solarBudget({waterKg,areaM2,radiationMJm2,latentFraction,collectionFraction=0}){
 if(![waterKg,areaM2].every(x=>Number.isFinite(x)&&x>0)||!Number.isFinite(radiationMJm2)||radiationMJm2<0||![latentFraction,collectionFraction].every(x=>Number.isFinite(x)&&x>=0&&x<=1))throw RangeError("invalid solar scenario");
 const incidentMJ=areaM2*radiationMJm2,latentMJ=incidentMJ*latentFraction,evaporatedKg=Math.min(waterKg,latentMJ/2.45),collectedKg=evaporatedKg*collectionFraction;
 return {incidentMJ,latentMJ,evaporatedKg,collectedKg,uncollectedVaporKg:evaporatedKg-collectedKg,remainingKg:waterKg-evaporatedKg,unusedLatentMJ:latentMJ-evaporatedKg*2.45,classification:"solar-only energy equivalent; prescribed fractions, not meteorological forecast or actual still yield; approximate constant latent heat"};
}

function concentrate({waterKg,evaporatedKg,composition,allowPrecipitation=true}){
 if(!Number.isFinite(waterKg)||waterKg<=0||!Number.isFinite(evaporatedKg)||evaporatedKg<0||evaporatedKg>waterKg||typeof allowPrecipitation!=="boolean")throw RangeError("invalid water inventory");
 const initial=speciate(composition),remainingKg=waterKg-evaporatedKg;
 if(remainingKg<=0)return {status:"held_dry",remainingKg};
 const factor=waterKg/remainingKg;
 const x={...composition,totalCa:composition.totalCa*factor,Na:composition.Na*factor,Cl:composition.Cl*factor};
 let result;
 try{result=allowPrecipitation?precipitation(x):{initial:speciate(x),final:speciate(x),removedMolKg:0,removedMgKg:0};}catch(e){if(e instanceof RangeError)return {status:"held_chemistry_envelope",remainingKg,factor,reason:e.message};throw e}
 const precipitatedMol=result.removedMolKg*remainingKg;
 return {status:"synthetic_screen",remainingKg,factor,initial,concentratedBeforePrecipitation:result.initial,final:result.final,precipitatedMol,precipitatedMg:precipitatedMol*100086.9,calciumResidualMol:composition.totalCa*waterKg-(result.final.ca+result.final.caB+result.final.caC+result.final.caOH)*remainingKg-precipitatedMol,NaResidualMol:composition.Na*waterKg-result.final.Na*remainingKg,ClResidualMol:composition.Cl*waterKg-result.final.Cl*remainingKg,alkResidualEq:initial.alk*waterKg-result.final.alk*remainingKg-2*precipitatedMol,classification:"single evaporation step then open-CO2 calcite equilibrium; no aerosol carryover, vapor contamination, precipitation kinetics or other solids; no safe-water claim"};
}

function proof(){
 const x={waterKg:100,composition:{totalCa:.001,Na:.002,Cl:.002,pCO2:.00042}},s={waterKg:100,areaM2:2,radiationMJm2:20,latentFraction:.5,collectionFraction:.7},b=solarBudget(s);
 const cases=[0,25,50,75].map(evaporatedKg=>concentrate({...x,evaporatedKg})),checks=[];
 const check=(name,v)=>{checks.push({name,pass:!!v});if(!v)throw Error(name)},near=(a,b,t=1e-9)=>Math.abs(a-b)<t;
 check("FAO reference conversion",near(solarBudget({waterKg:100,areaM2:1,radiationMJm2:2.45,latentFraction:1}).evaporatedKg,1));
 check("solar energy closure",near(b.latentMJ,b.evaporatedKg*2.45+b.unusedLatentMJ));
 check("water closure",near(s.waterKg,b.remainingKg+b.collectedKg+b.uncollectedVaporKg));
 check("zero radiation",solarBudget({...s,radiationMJm2:0}).evaporatedKg===0);
 check("zero conversion",solarBudget({...s,latentFraction:0}).evaporatedKg===0);
 check("zero collection",solarBudget({...s,collectionFraction:0}).collectedKg===0);
 check("collection not greater than evaporation",b.collectedKg<=b.evaporatedKg);
 check("evaporation inventory cap",solarBudget({...s,waterKg:1}).evaporatedKg===1);
 check("all reference cases valid",cases.every(r=>r.status==="synthetic_screen"));
 check("factor doubles at 50 percent loss",cases[2].factor===2);
 check("zero loss reproduces baseline equilibrium",near(cases[0].precipitatedMg,precipitation(x.composition).removedMgKg*100));
 check("nonvolatile calcium conservation",cases.every(r=>Math.abs(r.calciumResidualMol)<1e-10));
 check("sodium and chloride conserved",cases.every(r=>Math.abs(r.NaResidualMol)<1e-10&&Math.abs(r.ClResidualMol)<1e-10));
 check("alkalinity inventory conservation",cases.every(r=>Math.abs(r.alkResidualEq)<1e-10));
 check("increasing chloride concentration",cases.every((r,i)=>!i||r.final.Cl>cases[i-1].final.Cl));
 check("increasing total precipitate in selected cases",cases.every((r,i)=>!i||r.precipitatedMg>cases[i-1].precipitatedMg));
 check("final equilibrium saturation",cases.every(r=>Math.abs(r.final.SI)<1e-8));
 check("precipitation-disabled control",concentrate({...x,evaporatedKg:50,allowPrecipitation:false}).precipitatedMg===0);
 check("dry hold",concentrate({...x,evaporatedKg:100}).status==="held_dry");
 check("high concentration hold",concentrate({...x,evaporatedKg:99}).status==="held_chemistry_envelope");
 for(const [name,fn] of [["negative irradiation",()=>solarBudget({...s,radiationMJm2:-1})],["invalid fraction",()=>solarBudget({...s,latentFraction:1.1})],["overdraw",()=>concentrate({...x,evaporatedKg:101})],["missing inventory",()=>concentrate({...x,waterKg:null,evaporatedKg:0})]]){let ok=false;try{fn()}catch(e){ok=e instanceof RangeError}check(name,ok)}
 return {checks,solar:b,cases,physicalValidation:false,potabilityAuthority:false};
}
export {solarBudget,concentrate,proof};
if(typeof process!=='undefined'&&process.argv[1]?.endsWith('hydra-010-solar-evaporation.mjs'))console.log(JSON.stringify(proof(),null,2));
