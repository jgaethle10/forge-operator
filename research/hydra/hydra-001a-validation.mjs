// HYDRA-001A.2: offline split validation harness. Real data requires receipt audit; SHA format alone does not establish authenticity. No potable, allocation or forecasting claims.
const catalog = [
  {
    "id": "recharge",
    "url": "https://pubs.usgs.gov/publication/ofr20071238",
    "period": "WY1960–2001",
    "kind": "modeled recharge",
    "status": "catalog_verified_payload_not_ingested"
  },
  {
    "id": "pumping",
    "url": "https://pubs.usgs.gov/sir/2006/5205/",
    "period": "1960–2000",
    "kind": "estimated withdrawals",
    "status": "catalog_verified_payload_not_ingested"
  },
  {
    "id": "regional-model",
    "url": "https://pubs.usgs.gov/publication/sir20115155",
    "period": "1959-10–2001-09",
    "kind": "calibrated model output",
    "status": "catalog_verified_payload_not_ingested"
  },
  {
    "id": "kiona",
    "url": "https://waterdata.usgs.gov/monitoring-location/USGS-12510500/",
    "kind": "total river discharge; not groundwater-only discharge",
    "status": "catalog_verified_payload_not_ingested"
  },
  {
    "id": "watershed-ledger",
    "url": "https://github.com/jgaethle10/forge-operator/blob/de8463e65c677e8e3ca062517eb8ccdb699c4b21/systemia/research-service/watershed-history.mjs",
    "kind": "snow and river observation receipts; snapshot history not complete monthly groundwater forcing",
    "status": "source_code_reviewed_runtime_data_not_read"
  }
];

function validate(rows,split) {
  if (!Array.isArray(rows)||!Number.isInteger(split)||split<24||rows.length-split<12) throw Error("need 24 training and 12 holdout months");
  const first=rows[0]; const classifications=["synthetic","historical_model_comparison","independent_observational_proxy"];
  if(!first||!classifications.includes(first.classification)||typeof first.domain!=="string"||!first.domain)throw Error("classification/domain required");
  const num=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0;
  let prior;
  for(const r of rows){
    if(!r||r.classification!==first.classification||r.domain!==first.domain||r.unit!=="acre-ft/month"||r.targetKind!=="groundwater_discharge_proxy"||!["synthetic","modeled","independently_derived"].includes(r.targetBasis)||!["synthetic","modeled","estimated"].includes(r.forcingBasis)||![r.recharge,r.pumping,r.target].every(num))throw Error("incompatible or missing forcing/target");
    if(r.classification==="synthetic"&&(r.targetBasis!=="synthetic"||r.forcingBasis!=="synthetic"))throw Error("synthetic labeling mismatch");
    if(r.classification!=="synthetic"&&(r.forcingBasis==="synthetic"||r.targetBasis==="synthetic"))throw Error("mixed synthetic historical data");
    if(r.classification==="historical_model_comparison"&&r.targetBasis!=="modeled")throw Error("model comparison target required");
    if(r.classification==="independent_observational_proxy"&&r.targetBasis!=="independently_derived")throw Error("independent proxy required");
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(r.month))throw Error("bad month");
    const [y,m]=r.month.split("-").map(Number), n=y*12+m;
    if(prior!==undefined&&n!==prior+1)throw Error("duplicate, unsorted or missing month");
    prior=n;
    if(!r.provenance||!["recharge","pumping","target"].every(k=>typeof r.provenance[k]==="string"&&r.provenance[k].length>0))throw Error("missing source receipt references");
    if(r.classification!=="synthetic"&&!["recharge","pumping","target"].every(k=>/^[a-f0-9]{64}$/i.test(r.provenance[k])))throw Error("historical receipt SHA-256 required");
  }
}

function simulate(rows,storage,k){
  return rows.map(r=>{const available=storage+r.recharge,pumped=Math.min(available,r.pumping),out=(available-pumped)*k;
    const start=storage;storage=available-pumped-out;
    return {out,storage,unmet:r.pumping-pumped,residual:start+r.recharge-pumped-out-storage};
  });
}

function score(actual,predicted){
  const n=actual.length, mean=actual.reduce((a,b)=>a+b,0)/n;
  const sse=actual.reduce((a,b,i)=>a+(b-predicted[i])**2,0);
  const sst=actual.reduce((a,b)=>a+(b-mean)**2,0);
  return {rmse:Math.sqrt(sse/n),mae:actual.reduce((a,b,i)=>a+Math.abs(b-predicted[i]),0)/n,nse:sst>0?1-sse/sst:null};
}

function evaluate(rows,split){
  validate(rows,split);
  const train=rows.slice(0,split),test=rows.slice(split),actual=train.map(r=>r.target),holdout=test.map(r=>r.target);
  let best;
  for(const storage of [0,250,500,750,1000,1500])for(let j=1;j<=20;j++){
    const k=j/40, s=simulate(train,storage,k), loss=score(actual,s.map(x=>x.out)).rmse;
    if(!best||loss<best.trainRmse)best={initialStorage:storage,k,trainRmse:loss,endStorage:s[s.length-1].storage};
  }
  const pred=simulate(test,best.endStorage,best.k);
  const months=Array.from({length:12},(_,i)=>train.filter(r=>Number(r.month.slice(5))===i+1).map(r=>r.target));
  const baseline=test.map(r=>{const a=months[Number(r.month.slice(5))-1];return a.reduce((x,y)=>x+y,0)/a.length});
  const model=score(holdout,pred.map(x=>x.out)),seasonal=score(holdout,baseline);
  return {classification:rows[0].classification,domain:rows[0].domain,trainingMonths:split,holdoutMonths:test.length,trainEnd:train[train.length-1].month,holdoutStart:test[0].month,parameters:best,model,seasonal,beatsSeasonal:model.rmse<seasonal.rmse,holdoutUnmetPumping:pred.reduce((s,x)=>s+x.unmet,0),maxResidual:Math.max(...pred.map(x=>Math.abs(x.residual))),physicalValidation:false,decisionAuthority:false};
}

function fixture(){
  const rows=Array.from({length:48},(_,i)=>({month:`${1960+Math.floor(i/12)}-${String(i%12+1).padStart(2,"0")}`,classification:"synthetic",domain:"toy-catchment",unit:"acre-ft/month",targetKind:"groundwater_discharge_proxy",targetBasis:"synthetic",forcingBasis:"synthetic",recharge:100+45*Math.cos(i*Math.PI/6)+(i>=36?-25:0),pumping:35+(i%12>=5&&i%12<=8?35:0),target:0,provenance:{recharge:"fixture",pumping:"fixture",target:"fixture"}}));
  const truth=simulate(rows,750,0.125);return rows.map((r,i)=>({...r,target:truth[i].out}));
}

function proof(){
 const rows=fixture(),r=evaluate(rows,36),checks=[];
 const check=(name,pass)=>{checks.push({name,pass:!!pass});if(!pass)throw Error(name)};
 const reject=(name,mutate)=>{const x=rows.map(a=>({...a,provenance:{...a.provenance}}));mutate(x);let ok=false;try{evaluate(x,36)}catch{ok=true}check(name,ok)};
 check("known synthetic parameter recovery",r.parameters.initialStorage===750&&r.parameters.k===0.125);
 check("heldout synthetic RMSE near zero",r.model.rmse<1e-9);
 check("seasonal baseline comparison",r.beatsSeasonal);
 check("conservation",r.maxResidual<1e-9);
 check("chronological split",r.trainEnd==="1962-12"&&r.holdoutStart==="1963-01");
 const changed=rows.map((a,i)=>({...a,target:a.target+(i>=36?1000:0)}));
 const other=evaluate(changed,36);
 check("holdout label mutation cannot alter fitted parameters",JSON.stringify(other.parameters)===JSON.stringify(r.parameters));
 check("holdout label mutation alters error",other.model.rmse>r.model.rmse);
 check("not physical validation",!r.physicalValidation&&!r.decisionAuthority);
 reject("missing value",x=>x[4].recharge=null);
 reject("duplicate month",x=>x[4].month=x[3].month);
 reject("gap",x=>x.splice(4,1));
 reject("wrong units",x=>x[4].unit="cfs");
 reject("total streamflow substitution",x=>x[4].targetKind="total_streamflow");
 reject("mixed domain",x=>x[4].domain="other");
 reject("missing provenance",x=>delete x[4].provenance.target);
 reject("synthetic mislabeled as observed",x=>x.forEach(a=>a.classification="independent_observational_proxy"));
 reject("negative pumping",x=>x[4].pumping=-1);
 check("constant target NSE undefined",score([1,1],[1,1]).nse===null);
 return {checks,result:r,sourceCatalog:catalog,fieldStatus:"held_missing_historical_payloads_and_independent_proxy"};
}

export {catalog,validate,simulate,score,evaluate,fixture,proof};
if (process.argv[1]?.endsWith('hydra-001a-validation.mjs')) console.log(JSON.stringify(proof(),null,2));
