// HYDRA-009: reduced composition-resolved carbonate system, mol/kg water, 25 C.
// Equilibrium constants: https://github.com/phreeqc-dev/phreeqc3/blob/master/database/phreeqc.dat ; CaHCO3 log K=11.435-10.329; CaCO3 3.224; CaOH -12.780.
// Davies approximation, open CO2, neutral activity coefficients unity, no Na complexes, Mg, sulfate, other species or kinetics. Not PHREEQC validation or treatment design.
function speciate({totalCa,Na,Cl,pCO2,complexes=true}){
 if(![totalCa,Na,Cl].every(x=>Number.isFinite(x)&&x>=0&&x<=0.05)||!Number.isFinite(pCO2)||pCO2<0.0001||pCO2>0.1||typeof complexes!=="boolean")throw RangeError("invalid molal composition");
 const co2=10**(-1.468)*pCO2, K1=10**(-6.352),K2=10**(-10.329),Kw=1e-14;
 function at(pH,I){
 const s=Math.sqrt(I),g1=10**(-0.509*(s/(1+s)-0.3*I)),g2=g1**4,H=10**(-pH);
 const h=H/g1,oh=Kw/(H*g1),b=K1*co2/(H*g1),c=K2*b*g1/(H*g2);
 const rB=complexes?10**1.106*g2*b:0,rC=complexes?10**3.224*g2*g2*c:0,rOH=complexes?10**(-12.780)*g2/(H*g1):0;
 const ca=totalCa/(1+rB+rC+rOH),caB=ca*rB,caC=ca*rC,caOH=ca*rOH;
 const charge=Na+2*ca+caB+caOH+h-Cl-b-2*c-oh;
 const calculatedI=0.5*(Na+Cl+4*ca+caB+caOH+h+b+4*c+oh);
 return {pH,I,calculatedI,charge,ca,caB,caC,caOH,b,c,h,oh,co2,Na,Cl,g1,g2,calciumResidual:totalCa-ca-caB-caC-caOH,alk:b+2*c+oh-h+caB+2*caC+caOH,DIC:co2+b+c+caB+caC,SI:ca>0?Math.log10(g2*g2*ca*c)+8.48:null};
 }
 let I=0.5*(Na+Cl+4*totalCa);
 if(I>0.05)throw RangeError("outside Davies envelope");
 for(let j=0;j<300;j++){
 let lo=3,hi=11;if(at(lo,I).charge<0||at(hi,I).charge>0)throw RangeError("charge root outside pH bounds");
 for(let i=0;i<80;i++){const m=(lo+hi)/2;if(at(m,I).charge>0)lo=m;else hi=m}
 const r=at((lo+hi)/2,I);
 if(r.calculatedI>0.05)throw RangeError("computed ionic strength outside envelope");
 if(Math.abs(r.calculatedI-I)<1e-13)return {...r,iterations:j+1,classification:"reduced Na-Cl-Ca-carbonate, open CO2, 25 C, Davies; omitted ions and complexes not represented"};
 I=(I+r.calculatedI)/2;
 }
 throw Error("ionic strength not converged");
}

function precipitation(x){
 const initial=speciate(x);
 if(initial.SI===null||initial.SI<=0)return {status:"undersaturated_or_equilibrium",initial,final:initial,removedMolKg:0,removedMgKg:0};
 let lo=0,hi=x.totalCa;
 const at=q=>speciate({...x,totalCa:Math.max(0,x.totalCa-q)});
 for(let i=0;i<80;i++){const m=(lo+hi)/2,r=at(m);if(r.SI!==null&&r.SI>0)lo=m;else hi=m}
 const q=(lo+hi)/2,final=at(q);
 return {status:"precipitation_only_equilibrium",initial,final,removedMolKg:q,removedMgKg:q*100086.9,calciumResidual:x.totalCa-final.ca-final.caB-final.caC-final.caOH-q,alkResidual:initial.alk-final.alk-2*q};
}

function proof(){
 const cases=[0,0.005,0.02].map(salt=>precipitation({totalCa:0.001,Na:0.002+salt,Cl:0.002+salt,pCO2:0.00042}));
 const x={totalCa:0.001,Na:0.002,Cl:0.002,pCO2:0.00042},a=cases[0],no=precipitation({...x,complexes:false}),high=precipitation({...x,pCO2:0.01}),checks=[];
 const check=(name,pass)=>{checks.push({name,pass:!!pass});if(!pass)throw Error(name)};
 const near=(a,b,t=1e-10)=>Math.abs(a-b)<t;
 check("all scenarios converge",cases.every(r=>r.status==="precipitation_only_equilibrium"));
 check("initial and final electroneutrality",cases.every(r=>[r.initial,r.final].every(s=>Math.abs(s.charge)<1e-12)));
 check("ionic strength self consistency",cases.every(r=>[r.initial,r.final].every(s=>near(s.I,s.calculatedI,1e-12))));
 check("calcium conservation",cases.every(r=>Math.abs(r.calciumResidual)<1e-12));
 check("alkalinity stoichiometry",cases.every(r=>Math.abs(r.alkResidual)<1e-12));
 check("calcite SI closure",cases.every(r=>Math.abs(r.final.SI)<1e-9));
 check("salt inventory retained",cases.every(r=>r.initial.Na===r.final.Na&&r.initial.Cl===r.final.Cl));
 check("positive species",cases.every(r=>r.initial.caB>0&&r.initial.caC>0&&r.initial.caOH>0));
 check("complexes disabled null",no.initial.caB===0&&no.initial.caC===0&&no.initial.caOH===0);
 check("complexes reduce free calcium",a.initial.ca<no.initial.ca);
 check("precipitation changes ionic strength",a.final.I<a.initial.I);
 check("added salt increases ionic strength",cases.every((r,i)=>!i||r.initial.I>cases[i-1].initial.I));
 check("initial alkalinity charge identity",near(a.initial.alk,2*x.totalCa+x.Na-x.Cl));
 check("higher CO2 lowers pH",high.initial.pH<a.initial.pH);
 check("higher CO2 suppresses precipitation",high.removedMolKg===0);
 check("no calcium no precipitation",precipitation({totalCa:0,Na:0.002,Cl:0,pCO2:0.00042}).removedMolKg===0);
 check("mass bounded",cases.every(r=>r.removedMolKg>=0&&r.removedMolKg<=x.totalCa));
 check("neutral complex excluded from I",near(a.initial.calculatedI,0.5*(a.initial.Na+a.initial.Cl+4*a.initial.ca+a.initial.caB+a.initial.caOH+a.initial.h+a.initial.b+4*a.initial.c+a.initial.oh)));
 for(const [name,y] of [["missing calcium",{totalCa:null}],["negative sodium",{Na:-1}],["excess salt",{Na:0.05,Cl:0.05}],["invalid gas",{pCO2:0}]]){let ok=false;try{speciate({...x,...y})}catch(e){ok=e instanceof RangeError}check(name,ok)}
 return {checks,cases,noComplexes:no,highCO2:high,physicalValidation:false,phreeqcCompared:false,potabilityAuthority:false};
}
export {speciate,precipitation,proof};
if(typeof process!=='undefined'&&process.argv[1]?.endsWith('hydra-009-charge-speciation.mjs'))console.log(JSON.stringify(proof(),null,2));
