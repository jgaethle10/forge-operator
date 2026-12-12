// HYDRA-007: quantitative magnetic and mineral-equilibrium nulls; not a treatment model.
// https://pmc.ncbi.nlm.nih.gov/articles/PMC2675569/ ; https://pmc.ncbi.nlm.nih.gov/articles/PMC5415224/
// Carbonate constants inherited from HYDRA-001BC; ideal open CO2, no activity corrections or nucleation kinetics.
import {carbonate} from './hydra-001bc-chemistry.mjs';
function magnetic({B1,B2,gradientTPerM,conductivitySm,speedMs,temperatureK=298.15}){
 if(![B1,B2,gradientTPerM,conductivitySm,speedMs,temperatureK].every(Number.isFinite)||Math.abs(B1)>10||Math.abs(B2)>10||conductivitySm<0||speedMs<0||temperatureK<=0)throw RangeError("invalid screening input");
 const chi=-9e-6,mu0=4*Math.PI*1e-7,rho=997,g=9.80665,kB=1.380649e-23,numberDensity=3.33e28;
 const pressureDifference=chi*(B2**2-B1**2)/(2*mu0),forceDensity=chi*B2*gradientTPerM/mu0;
 return {pressureDifferencePa:pressureDifference,headDifferenceM:pressureDifference/(rho*g),forceDensityNm3:forceDensity,thermalRatio:Math.abs(chi)*B2**2/(2*mu0*numberDensity*kB*temperatureK),motionalCurrentScaleAm2:conductivitySm*speedMs*Math.abs(B2),lorentzForceScaleNm3:conductivitySm*speedMs*B2**2,classification:"linear bulk diamagnetism; signed collinear field gradient; perpendicular velocity and imposed E=0 current scale, not actual closed-circuit current; bulk energy per molecule is not molecular bond energy or evidence of persistence",physicalValidation:false};
}

function precipitate({alkalinityEqL,freeCalciumMolL,pCO2Atm}){
 const start=carbonate({alkalinityEqL,freeCalciumMolL,pCO2Atm});
 const at=x=>carbonate({alkalinityEqL:Math.max(0,alkalinityEqL-2*x),freeCalciumMolL:Math.max(0,freeCalciumMolL-x),pCO2Atm});
 if(start.calciteSI===null||start.calciteSI<=0)return {status:"no_precipitation_predicted",initial:start,final:start,precipitatedMolL:0,precipitatedMgL:0,calciumResidual:0,alkalinityResidual:0};
 let lo=0,hi=Math.min(freeCalciumMolL,alkalinityEqL/2);
 if(hi<=0)return {status:"held_inventory_limit"};
 const upper=at(hi);
 if(upper.calciteSI!==null&&upper.calciteSI>0)return {status:"held_no_equilibrium_bracket"};
 for(let i=0;i<90;i++){const mid=(lo+hi)/2,r=at(mid);if(r.calciteSI!==null&&r.calciteSI>0)lo=mid;else hi=mid}
 const x=(lo+hi)/2,final=at(x);
 return {status:"ideal_equilibrium_precipitation_capacity",initial:start,final,precipitatedMolL:x,precipitatedMgL:x*100086.9,calciumResidual:freeCalciumMolL-(freeCalciumMolL-x)-x,alkalinityResidual:alkalinityEqL-final.alk-2*x,classification:"ideal open CO2, fixed volume and temperature 25 C, calcium complexes ignored, precipitation-only equilibrium capacity, no kinetics or field validation"};
}

function proof(){
 const checks=[],check=(name,p)=>{checks.push({name,pass:!!p});if(!p)throw Error(name)},near=(a,b,t=1e-10)=>Math.abs(a-b)<t;
 const x={B1:0,B2:0.5,gradientTPerM:10,conductivitySm:0.05,speedMs:0.1},m=magnetic(x),uniform=magnetic({...x,B1:0.5,gradientTPerM:0}),zero=magnetic({...x,B2:0,gradientTPerM:0}),reverse=magnetic({...x,B2:-0.5,gradientTPerM:-10}),doubled=magnetic({...x,B2:1});
 check("zero field null",zero.pressureDifferencePa===0&&zero.forceDensityNm3===0&&zero.thermalRatio===0);
 check("uniform field no bulk gradient force",uniform.pressureDifferencePa===0&&uniform.forceDensityNm3===0);
 check("water attracted toward weaker field",m.forceDensityNm3<0);
 check("field reversal preserves diamagnetic force",near(m.forceDensityNm3,reverse.forceDensityNm3));
 check("field reversal preserves pressure",near(m.pressureDifferencePa,reverse.pressureDifferencePa));
 check("quadratic pressure scaling",near(doubled.pressureDifferencePa/m.pressureDifferencePa,4));
 check("head-pressure conversion",near(m.headDifferenceM*997*9.80665,m.pressureDifferencePa));
 check("bulk magnetic energy small compared to thermal at 0.5 T",m.thermalRatio<1e-6);
 check("zero conductivity current scale null",magnetic({...x,conductivitySm:0}).lorentzForceScaleNm3===0);
 check("zero velocity current scale null",magnetic({...x,speedMs:0}).motionalCurrentScaleAm2===0);
 const a={alkalinityEqL:0.002,freeCalciumMolL:0.001,pCO2Atm:0.00042},p=precipitate(a),und=precipitate({...a,pCO2Atm:0.01}),low=precipitate({...a,freeCalciumMolL:0.0001});
 check("supersaturation yields equilibrium capacity",p.status==="ideal_equilibrium_precipitation_capacity"&&p.precipitatedMolL>0);
 check("calcite equilibrium closes",Math.abs(p.final.calciteSI)<1e-9);
 check("calcium balance closes",Math.abs(p.calciumResidual)<1e-12);
 check("alkalinity balance closes",Math.abs(p.alkalinityResidual)<1e-12);
 check("precipitate within calcium and alkalinity inventory",p.precipitatedMolL<=Math.min(a.freeCalciumMolL,a.alkalinityEqL/2));
 check("undersaturation does not imply precipitation",und.precipitatedMolL===0);
 check("less calcium lowers capacity",low.precipitatedMolL<p.precipitatedMolL);
 check("no calcium null",precipitate({...a,freeCalciumMolL:0}).precipitatedMolL===0);
 check("mass conversion",near(p.precipitatedMgL,p.precipitatedMolL*100086.9));
 for(const [name,f] of [["invalid field",()=>magnetic({...x,B2:NaN})],["negative conductivity",()=>magnetic({...x,conductivitySm:-1})],["invalid temperature",()=>magnetic({...x,temperatureK:0})],["invalid alkalinity",()=>precipitate({...a,alkalinityEqL:-1})]]){let ok=false;try{f()}catch(e){ok=e instanceof RangeError}check(name,ok)}
 return {checks,magnetic:m,uniform,precipitation:p,undersaturated:und,lowerCalcium:low,physicalValidation:false,potabilityAuthority:false};
}
export {magnetic,precipitate,proof};
if(typeof process!=='undefined'&&process.argv[1]?.endsWith('hydra-007-field-mineral.mjs'))console.log(JSON.stringify(proof(),null,2));
