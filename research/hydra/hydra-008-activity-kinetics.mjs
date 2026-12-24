// HYDRA-008: fixed ionic-strength Davies sensitivity, mol/kg water at 25 C. I=0 mathematical limit, nonzero I prescribed not solved; minimum species I check is necessary not sufficient. No charge balance, calcium complexes, kinetic calibration or potable use.
// https://wwwbrr.cr.usgs.gov/projects/GWC_coupled/phreeqc/html/final-10.html
// https://wwwbrr.cr.usgs.gov/projects/GWC_coupled/phreeqc.v1/faq.html
function gamma(z,I){
 if(!Number.isInteger(z)||Math.abs(z)>4||!Number.isFinite(I)||I<0||I>0.05)throw RangeError("outside Davies screening envelope");
 const s=Math.sqrt(I);return 10**(-0.509*z*z*(s/(1+s)-0.3*I));
}

function speciate({alkalinityEqKg,freeCaMolKg,pCO2Atm,I}){
 if(!Number.isFinite(alkalinityEqKg)||alkalinityEqKg<0||alkalinityEqKg>0.005||!Number.isFinite(freeCaMolKg)||freeCaMolKg<0||freeCaMolKg>0.0025||!Number.isFinite(pCO2Atm)||pCO2Atm<0.0001||pCO2Atm>0.1)throw RangeError("outside model envelope");
 const g1=gamma(1,I),g2=gamma(2,I),K1=10**(-6.352),K2=10**(-10.329),Kw=1e-14,co2=10**(-1.468)*pCO2Atm;
 function at(pH){const H=10**(-pH),hco3=K1*co2/(H*g1),co3=K2*hco3*g1/(H*g2),oh=Kw/(H*g1),h=H/g1;return {pH,hco3,co3,co2,h,oh,alk:hco3+2*co3+oh-h,SI:freeCaMolKg>0?Math.log10(g2*g2*freeCaMolKg*co3)+8.48:null}}
 let lo=3,hi=11;if(at(lo).alk>alkalinityEqKg||at(hi).alk<alkalinityEqKg)throw RangeError("root unbracketed");
 for(let i=0;i<90;i++){let mid=(lo+hi)/2;if(at(mid).alk<alkalinityEqKg)lo=mid;else hi=mid}
 const r=at((lo+hi)/2);
 const minimumI=0.5*(4*freeCaMolKg+r.hco3+4*r.co3+r.h+r.oh);
 return {...r,g1,g2,I,minimumI,ionicStrengthBelowSpeciesMinimum:I+1e-12<minimumI,alkResidual:r.alk-alkalinityEqKg,freeCaMolKg,classification:"fixed imposed ionic strength, molal concentrations, 25 C, no ion complexes or charge-balance solve; I=0 is mathematical ideal limit only"};
}

function capacity(x){
 const initial=speciate(x);
 if(x.I!==0&&initial.ionicStrengthBelowSpeciesMinimum)return {status:"held_ionic_strength_below_species_minimum",initial};
 if(initial.SI===null||initial.SI<=0)return {status:"no_precipitation_in_screen",initial,final:initial,removedMolKg:0,removedMgKg:0};
 const at=q=>speciate({...x,alkalinityEqKg:Math.max(0,x.alkalinityEqKg-2*q),freeCaMolKg:Math.max(0,x.freeCaMolKg-q)});
 let lo=0,hi=Math.min(x.alkalinityEqKg/2,x.freeCaMolKg);
 if(hi<=0||at(hi).SI>0)return {status:"held_unbracketed",initial};
 for(let i=0;i<90;i++){const mid=(lo+hi)/2;if(at(mid).SI>0)lo=mid;else hi=mid}
 const q=(lo+hi)/2,final=at(q);return {status:"equilibrium_screen",initial,final,removedMolKg:q,removedMgKg:q*100086.9,calciumResidual:x.freeCaMolKg-final.freeCaMolKg-q,alkResidual:x.alkalinityEqKg-final.alk-2*q};
}

function kinetics({capacityMolKg,ratePerHour,hours}){
 if(![capacityMolKg,ratePerHour,hours].every(v=>Number.isFinite(v)&&v>=0))throw RangeError("invalid kinetics");
 return capacityMolKg*(-Math.expm1(-ratePerHour*hours));
}

function proof(){
 const x={alkalinityEqKg:0.002,freeCaMolKg:0.001,pCO2Atm:0.00042,I:0},cases=[0,0.005,0.02,0.05].map(I=>capacity({...x,I})),checks=[];
 const check=(name,pass)=>{checks.push({name,pass:!!pass});if(!pass)throw Error(name)},near=(a,b,t=1e-9)=>Math.abs(a-b)<t;
 check("ideal gamma",gamma(1,0)===1&&gamma(2,0)===1);
 check("neutral gamma",gamma(0,0.05)===1);
 check("charge symmetry",gamma(-2,0.02)===gamma(2,0.02));
 check("divalent correction stronger",gamma(2,0.02)<gamma(1,0.02));
 check("Davies reference at I=.01",near(gamma(1,0.01),0.902099148,1e-6));
 check("ideal limit matches prior arithmetic",near(cases[0].removedMgKg,51.30144372260853,1e-7));
 check("all cases bracket equilibrium",cases.every(r=>r.status==="equilibrium_screen"));
 check("alkalinity closure",cases.every(r=>Math.abs(r.alkResidual)<1e-12));
 check("calcium closure",cases.every(r=>Math.abs(r.calciumResidual)<1e-12));
 check("SI closure",cases.every(r=>Math.abs(r.final.SI)<1e-9));
 check("activity correction lowers initial SI in selected range",cases.every((r,i)=>!i||r.initial.SI<cases[i-1].initial.SI));
 check("activity correction lowers capacity in selected range",cases.every((r,i)=>!i||r.removedMolKg<cases[i-1].removedMolKg));
 check("impossible imposed I held",capacity({...x,I:0.0001}).status==="held_ionic_strength_below_species_minimum");
 check("undersaturation no precipitation",capacity({...x,I:0.02,pCO2Atm:0.01}).removedMolKg===0);
 check("zero calcium no precipitation",capacity({...x,I:0.02,freeCaMolKg:0}).removedMolKg===0);
 const k={capacityMolKg:cases[2].removedMolKg,ratePerHour:0.5,hours:2};
 check("zero time null",kinetics({...k,hours:0})===0);
 check("zero rate null",kinetics({...k,ratePerHour:0})===0);
 check("monotonic rate sensitivity",kinetics({...k,ratePerHour:2})>kinetics(k));
 check("kinetic surrogate bounded",kinetics({...k,hours:1000})<=k.capacityMolKg);
 check("half-life identity",near(kinetics({...k,hours:Math.log(2)/k.ratePerHour}),k.capacityMolKg/2));
 for(const [name,f] of [["high I",()=>gamma(2,0.1)],["negative I",()=>gamma(1,-1)],["missing calcium",()=>speciate({...x,freeCaMolKg:null})],["negative rate",()=>kinetics({...k,ratePerHour:-1})]]){let ok=false;try{f()}catch(e){ok=e instanceof RangeError}check(name,ok)}
 return {checks,cases,kineticExample:{slowMgKg:kinetics(k)*100086.9,fastMgKg:kinetics({...k,ratePerHour:2})*100086.9,assumedRates:[0.5,2]},classification:"fixed-I Davies sensitivity and assumed first-order capacity approach, not a full speciation or crystallization rate model",physicalValidation:false,phreeqcCompared:false};
}
export {gamma,speciate,capacity,kinetics,proof};
if(typeof process!=='undefined'&&process.argv[1]?.endsWith('hydra-008-activity-kinetics.mjs'))console.log(JSON.stringify(proof(),null,2));
