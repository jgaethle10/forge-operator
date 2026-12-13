// HYDRA-011 moist air cooling / condensation reference screen; no measured yield or safety claims.
// FAO-56 https://www.fao.org/4/x0490e/x0490e07.htm ; reference table https://www.fao.org/4/X0490E/x0490e0j.htm ; ASHRAE https://handbook.ashrae.org/Handbooks/F21/SI/F21_Ch01/F21_Ch01_si.aspx
function saturationKPa(t){
 if(!Number.isFinite(t)||t<0||t>45)throw RangeError("liquid-water approximation requires 0–45 C");
 return 0.6108*Math.exp(17.27*t/(t+237.3));
}

function air({t,rh,p=101.325}){
 if(!Number.isFinite(rh)||rh<0||rh>1||!Number.isFinite(p)||p<75||p>110)throw RangeError("invalid humidity or pressure");
 const es=saturationKPa(t),pv=rh*es,w=.62198*pv/(p-pv),v=.287042*(t+273.15)*(1+1.607858*w)/p;
 const l=pv>0?Math.log(pv/.6108):null,dew=l===null?null:237.3*l/(17.27-l);
 return {t,rh,p,es,pv,w,v,dewPointC:dew!==null&&dew>=0?dew:null,dewPointStatus:dew===null||dew<0?"below_liquid_range":"computed",h:1.006*t+w*(2501+1.86*t)};
}

function cool({t,rh,p=101.325,outletC,volumeM3,cop,auxKWh=0,heatRecoveryFraction=0}){
 if(!Number.isFinite(outletC)||outletC>t||!Number.isFinite(volumeM3)||volumeM3<0||!Number.isFinite(cop)||cop<=0||!Number.isFinite(auxKWh)||auxKWh<0||!Number.isFinite(heatRecoveryFraction)||heatRecoveryFraction<0||heatRecoveryFraction>1)throw RangeError("invalid cooling scenario");
 const a=air({t,rh,p}),sat=air({t:outletC,rh:1,p}),wOut=Math.min(a.w,sat.w),massDry=volumeM3/a.v,condensedKg=(a.w-wOut)*massDry,hOut=1.006*outletC+wOut*(2501+1.86*outletC),liquidKJ=condensedKg*4.186*outletC;
 const coolingKWh=Math.max(0,(massDry*(a.h-hOut)-liquidKJ)/3600),compressorKWh=coolingKWh/cop,energyKWh=compressorKWh+auxKWh,rejectionKWh=coolingKWh+compressorKWh;
 return {a,outletC,volumeM3,massDry,wOut,condensedKg,coolingKWh,compressorKWh,energyKWh,rejectionKWh,recoverableHeatKWh:rejectionKWh*heatRecoveryFraction,waterResidualKg:massDry*a.w-massDry*wOut-condensedKg,heatResidualKWh:massDry*a.h/3600-massDry*hOut/3600-liquidKJ/3600-coolingKWh,kWhPerKg:condensedKg>0?energyKWh/condensedKg:null,classification:"idealized single-pass coil at specified outlet temperature; constant assumed COP and auxiliaries, no geometry, pressure drop, defrost, fouling, or potability authority"};
}

function proof(){
 const checks=[],check=(n,p)=>{checks.push({name:n,pass:!!p});if(!p)throw Error(n)},near=(a,b,t=1e-9)=>Math.abs(a-b)<t;
 const table=[[5,.872],[10,1.228],[15,1.705],[20,2.338],[25,3.168],[30,4.243],[35,5.623],[40,7.376]].map(([t,reference])=>({t,reference,predicted:saturationKPa(t)}));
 check("FAO eight rounded table values",table.every(r=>Math.abs(r.reference-r.predicted)<.00051));
 check("ASHRAE 20 C saturation humidity ratio within 1 percent",Math.abs(air({t:20,rh:1}).w/.014761-1)<.01);
 const input={t:30,rh:.6,outletC:10,volumeM3:1000,cop:3,auxKWh:.2,heatRecoveryFraction:.5},r=cool(input),dry=cool({...input,rh:.3}),humid=cool({...input,rh:.8}),warm=cool({...input,outletC:20}),nullCase=cool({...input,outletC:30});
 check("dew point below inlet",r.a.dewPointC<30&&r.a.dewPointC>20);
 check("saturated air dew point identity",near(air({t:20,rh:1}).dewPointC,20));
 check("dry air dew point held",air({t:20,rh:0}).dewPointC===null);
 check("dew point threshold",cool({...input,outletC:25}).condensedKg===0);
 check("water conservation", [r,dry,humid,warm].every(x=>near(x.waterResidualKg,0)));
 check("enthalpy conservation",[r,dry,humid,warm].every(x=>near(x.heatResidualKWh,0)));
 check("higher humidity raises yield",humid.condensedKg>r.condensedKg&&r.condensedKg>dry.condensedKg);
 check("colder outlet raises yield",r.condensedKg>warm.condensedKg);
 check("no cooling null",near(nullCase.coolingKWh,0)&&nullCase.condensedKg===0);
 check("no yield intensity undefined",nullCase.kWhPerKg===null);
 check("zero air volume null",cool({...input,volumeM3:0}).condensedKg===0);
 check("doubling air volume doubles yield",near(cool({...input,volumeM3:2000}).condensedKg,2*r.condensedKg));
 check("COP affects energy not mass",near(cool({...input,cop:6}).condensedKg,r.condensedKg)&&near(cool({...input,cop:6}).compressorKWh,r.compressorKWh/2));
 check("heat recovery cannot exceed rejection",r.recoverableHeatKWh<=r.rejectionKWh);
 check("heat recovery not subtracted from electrical demand",near(cool({...input,heatRecoveryFraction:1}).energyKWh,r.energyKWh));
 check("condenser heat balance",near(r.rejectionKWh,r.coolingKWh+r.compressorKWh));
 for(const [n,f] of [["invalid RH",()=>cool({...input,rh:1.1})],["freezing outlet held",()=>cool({...input,outletC:-1})],["invalid COP",()=>cool({...input,cop:0})],["outlet hotter than inlet",()=>cool({...input,outletC:31})],["missing airflow",()=>cool({...input,volumeM3:null})]]){let ok=false;try{f()}catch(e){ok=e instanceof RangeError}check(n,ok)}
 return {checks,table,maxTableErrorKPa:Math.max(...table.map(x=>Math.abs(x.reference-x.predicted))),baseline:r,dry,humid,warm,physicalValidation:false,potabilityAuthority:false};
}
export {saturationKPa,air,cool,proof};
if(typeof process!=='undefined'&&process.argv[1]?.endsWith('hydra-011-condensation.mjs'))console.log(JSON.stringify(proof(),null,2));
