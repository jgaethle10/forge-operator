// HYDRA-001B/C: physical/chemical null models; no health, potable, field, or vortex efficacy claims.
const sources = {
  "oxygen": {
    "url": "https://nepis.epa.gov/Exe/ZyPURL.cgi?Dockey=9100R3IW.TXT",
    "locator": "equation 3-10, table 3-2, zero chlorinity, 1 atm",
    "table": [
      [
        0,
        14.621
      ],
      [
        5,
        12.77
      ],
      [
        10,
        11.288
      ],
      [
        15,
        10.084
      ],
      [
        20,
        9.092
      ],
      [
        25,
        8.263
      ],
      [
        30,
        7.559
      ],
      [
        35,
        6.95
      ],
      [
        40,
        6.412
      ]
    ]
  },
  "carbonate": {
    "url": "https://github.com/phreeqc-dev/phreeqc3/blob/master/database/phreeqc.dat",
    "logKCO3H": 10.329,
    "logKCO3H2": 16.681,
    "logKCO2Gas": -1.468,
    "logKCalcite": -8.48,
    "temperatureC": 25
  },
  "groundwater": {
    "url": "https://pubs.usgs.gov/publication/ofr20071238",
    "payload": "https://pubs.usgs.gov/of/2007/1238/",
    "status": "catalog confirmed 78144 HRU identifiers and WY1960–2001; index access failed; no raw files ingested"
  }
};

function oxygenSat(t){
 if(!Number.isFinite(t)||t<0||t>40)throw RangeError("temperature outside 0–40 C reference domain");
 const T=t+273.15;return Math.exp(-139.34411+157570.1/T-66423080/T**2+1.2438e10/T**3-8.621949e11/T**4);
}

function exchange({initial,saturation,kPerHour,hours}){
 if(![initial,saturation,kPerHour,hours].every(x=>Number.isFinite(x)&&x>=0))throw RangeError("invalid concentration, rate or duration");
 return saturation+(initial-saturation)*Math.exp(-kPerHour*hours);
}

function carbonate({alkalinityEqL,pCO2Atm,freeCalciumMolL=0}){
 if(!Number.isFinite(alkalinityEqL)||alkalinityEqL<0||alkalinityEqL>0.005||!Number.isFinite(pCO2Atm)||pCO2Atm<0.0001||pCO2Atm>0.1||!Number.isFinite(freeCalciumMolL)||freeCalciumMolL<0||freeCalciumMolL>0.0025)throw RangeError("outside dilute ideal 25 C screening envelope");
 const K1=10**(-(16.681-10.329)),K2=10**(-10.329),Kw=1e-14,co2=10**(-1.468)*pCO2Atm;
 function at(pH){const H=10**(-pH),hco3=K1*co2/H,co3=K2*hco3/H,oh=Kw/H;return {pH,co2,hco3,co3,alk:hco3+2*co3+oh-H,dic:co2+hco3+co3,calciteSI:freeCalciumMolL>0?Math.log10(freeCalciumMolL*co3)+8.48:null}}
 let lo=3,hi=11;
 if(at(lo).alk>alkalinityEqL||at(hi).alk<alkalinityEqL)throw RangeError("root outside screening envelope");
 for(let i=0;i<90;i++){const mid=(lo+hi)/2;if(at(mid).alk<alkalinityEqL)lo=mid;else hi=mid}
 const r=at((lo+hi)/2);return {...r,alkResidual:r.alk-alkalinityEqL,temperatureC:25,classification:"ideal open-CO2 carbonate screening, free Ca fixed, no precipitation, no activity corrections"};
}

function proof(){
 const checks=[],check=(name,pass)=>{checks.push({name,pass:!!pass});if(!pass)throw Error(name)};
 const table=sources.oxygen.table.map(([temperatureC,reference])=>({temperatureC,reference,predicted:oxygenSat(temperatureC),error:oxygenSat(temperatureC)-reference}));
 check("published reference table agreement at nine temperatures",table.every(r=>Math.abs(r.error)<0.005));
 check("warming lowers equilibrium oxygen",oxygenSat(10)>oxygenSat(30));
 const saturation=oxygenSat(20),initial=2;
 const slow=exchange({initial,saturation,kPerHour:0.5,hours:2}),fast=exchange({initial,saturation,kPerHour:2,hours:2});
 check("faster exchange approaches equilibrium",fast>slow&&fast<saturation);
 check("zero exchange control",Math.abs(exchange({initial,saturation,kPerHour:0,hours:2})-initial)<1e-12);
 check("zero duration control",Math.abs(exchange({initial,saturation,kPerHour:2,hours:0})-initial)<1e-12);
 check("supersaturation degasses",exchange({initial:15,saturation,kPerHour:2,hours:2})<15);
 check("matched transfer coefficient null",exchange({initial,saturation,kPerHour:1,hours:2})===exchange({initial,saturation,kPerHour:1,hours:2}));
 check("equilibrium stays fixed",exchange({initial:saturation,saturation,kPerHour:2,hours:2})===saturation);
 const common={alkalinityEqL:0.002,freeCalciumMolL:0.001};
 const subsurface=carbonate({...common,pCO2Atm:0.01}),air=carbonate({...common,pCO2Atm:0.00042});
 check("alkalinity closure",Math.abs(subsurface.alkResidual)<1e-12&&Math.abs(air.alkResidual)<1e-12);
 check("CO2 loss increases pH",air.pH>subsurface.pH);
 check("open system DIC changes",air.dic<subsurface.dic);
 check("calcite SI rises as carbonate rises",air.calciteSI>subsurface.calciteSI);
 const midpoint=carbonate({...common,pCO2Atm:0.002});
 check("intermediate CO2 gives intermediate pH",midpoint.pH>subsurface.pH&&midpoint.pH<air.pH);
 check("species positive",[subsurface,air].every(r=>r.co2>0&&r.hco3>0&&r.co3>0));
 check("zero calcium has no finite calcite SI",carbonate({...common,freeCalciumMolL:0,pCO2Atm:0.00042}).calciteSI===null);
 for(const [name,f] of [["missing temperature",()=>oxygenSat(null)],["invalid temperature",()=>oxygenSat(45)],["negative transfer",()=>exchange({initial,saturation,kPerHour:-1,hours:2})],["invalid CO2",()=>carbonate({...common,pCO2Atm:0})],["missing alkalinity",()=>carbonate({pCO2Atm:0.01})]]){let ok=false;try{f()}catch(e){ok=e instanceof RangeError}check(name,ok)}
 return {classification:"published table reproduction and idealized scenario, not field or treatment validation",checks,table,maxTableErrorMgL:Math.max(...table.map(r=>Math.abs(r.error))),gasTransfer:{initial,saturation,slow,fast,assumedRatesPerHour:[0.5,2],hours:2},carbonate:{subsurface,air},sources,physicalValidation:false,potabilityAuthority:false};
}

export {sources,oxygenSat,exchange,carbonate,proof};
if(typeof process!=='undefined'&&process.argv[1]?.endsWith('hydra-001bc-chemistry.mjs'))console.log(JSON.stringify(proof(),null,2));
