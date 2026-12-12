import {pipe,rotation} from './hydra-005-flow-reference.mjs';
import {oxygenSat,exchange,carbonate} from './hydra-001bc-chemistry.mjs';
function scenario(input){
 const {diameterM,lengthM,flowM3s,omega,oxygenIn,kO2,kCO2,alkalinityEqL,freeCalciumMolL,pCO2In,pCO2Air,contactHours,pumpEfficiency}=input;
 if(![oxygenIn,kO2,kCO2,contactHours].every(x=>Number.isFinite(x)&&x>=0)||!Number.isFinite(pumpEfficiency)||pumpEfficiency<=0||pumpEfficiency>1||!Number.isFinite(pCO2In)||!Number.isFinite(pCO2Air))throw RangeError("missing or invalid scenario inputs");
 const p=pipe({diameterM,lengthM,flowM3s}),r=rotation({radiusM:0.1,meanDepthM:0.15,vesselHeightM:0.3,omega});
 if(p.status!=="analytic_laminar_reference"||r.status!=="rigid_body_reference"||p.residenceS===null)return {status:"held_geometry_or_no_flow",pipe:p,rotation:r,potabilityAuthority:false};
 const before=carbonate({alkalinityEqL,freeCalciumMolL,pCO2Atm:pCO2In});
 carbonate({alkalinityEqL,freeCalciumMolL,pCO2Atm:pCO2Air});
 // Hypothetical separate air-contact tank. Effective pCO2 relaxation is a sensitivity surrogate, not a carbon mass-transfer ODE.
 const effectiveCO2=exchange({initial:pCO2In,saturation:pCO2Air,kPerHour:kCO2,hours:contactHours});
 const after=carbonate({alkalinityEqL,freeCalciumMolL,pCO2Atm:effectiveCO2});
 const doOut=exchange({initial:oxygenIn,saturation:oxygenSat(25),kPerHour:kO2,hours:contactHours});
 return {status:"synthetic_screen",pipe:p,rotation:r,oxygenOutMgL:doOut,effectivePCO2Atm:effectiveCO2,before,after,pipeFrictionElectricWhPerM3:p.pressurePa/(3600*pumpEfficiency),classification:"separate ideal pipe, rigid-body rotation and gas-contact stages; no feedback or geometry-derived gas transfer; 25 C chemistry, approximate 20 C pipe properties; no precipitation kinetics, actual system energy, or potable authority",potabilityAuthority:false,physicalValidation:false};
}
function proof(){
 const x={diameterM:0.02,lengthM:2,flowM3s:0.00002,omega:10,oxygenIn:2,kO2:0.5,kCO2:0.5,alkalinityEqL:0.002,freeCalciumMolL:0.001,pCO2In:0.01,pCO2Air:0.00042,contactHours:2,pumpEfficiency:0.6};
 const a=scenario(x),fast=scenario({...x,kO2:2,kCO2:2}),wide=scenario({...x,diameterM:0.04}),reverse=scenario({...x,omega:-10}),zero=scenario({...x,contactHours:0}),checks=[];
 const near=(a,b)=>Math.abs(a-b)<1e-9,check=(name,pass)=>{checks.push({name,pass:!!pass});if(!pass)throw Error(name)};
 check("valid staged model",a.status==="synthetic_screen");
 check("faster oxygen transfer increases DO",fast.oxygenOutMgL>a.oxygenOutMgL);
 check("faster effective CO2 relaxation lowers effective pCO2",fast.effectivePCO2Atm<a.effectivePCO2Atm);
 check("CO2 sensitivity raises pH",fast.after.pH>a.after.pH);
 check("CO2 sensitivity raises saturation index",fast.after.calciteSI>a.after.calciteSI);
 check("alkalinity closure",Math.abs(fast.after.alkResidual)<1e-12);
 check("diameter reduces pipe friction",near(a.pipeFrictionElectricWhPerM3/wide.pipeFrictionElectricWhPerM3,16));
 check("diameter alone does not change assumed contact stage",near(wide.oxygenOutMgL,a.oxygenOutMgL)&&near(wide.after.pH,a.after.pH));
 check("rotation reversal changes vorticity",a.rotation.vorticityZ===-reverse.rotation.vorticityZ);
 check("rotation alone does not change assumed chemistry",near(reverse.after.pH,a.after.pH)&&near(reverse.oxygenOutMgL,a.oxygenOutMgL));
 check("zero contact preserves oxygen and pH",near(zero.oxygenOutMgL,x.oxygenIn)&&near(zero.after.pH,zero.before.pH));
 check("zero rate preserves oxygen and CO2",near(scenario({...x,kO2:0,kCO2:0}).oxygenOutMgL,x.oxygenIn)&&near(scenario({...x,kO2:0,kCO2:0}).effectivePCO2Atm,x.pCO2In));
 check("turbulent pipe held",scenario({...x,flowM3s:0.001}).status.startsWith("held"));
 check("overflow held",scenario({...x,omega:100}).status.startsWith("held"));
 check("zero flow held",scenario({...x,flowM3s:0}).status.startsWith("held"));
 check("no safety authority",!a.potabilityAuthority&&!a.physicalValidation);
 for(const [name,y] of [["invalid efficiency",{pumpEfficiency:0}],["missing contact",{contactHours:null}],["negative rate",{kO2:-1}],["invalid CO2",{pCO2Air:0}]]){let ok=false;try{scenario({...x,...y})}catch{ok=true} // air endpoint must be validated even if finite-time surrogate remains in domain
 if(name==="invalid CO2"){check(name,ok);continue}check(name,ok)}
 return {checks,baseline:a,fast,wide,reverse,zero};
}
export {scenario,proof};
if(typeof process!=='undefined'&&process.argv[1]?.endsWith('hydra-006-coupled-screen.mjs'))console.log(JSON.stringify(proof(),null,2));
