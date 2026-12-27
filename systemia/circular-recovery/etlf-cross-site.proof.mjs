// Comparative landfill research, part of existing Circular Recovery / ETLF heartbeat continuation.
// Public source leads recovered 2026-12-27; search-index excerpts only, not raw PDF custody.
// Wallkill Town Landfill DEC 336017, 2017 periodic review report, reporting period 2012-07-30 to 2017-01-01:
// https://extapps.dec.ny.gov/data/DecDocs/336017/Report.HW.336017.2017-02-13.2017%20PRR.pdf
// Indexed p.10: describes gas vent monitoring, groundwater and surface-water sampling;
// surface-water samples were sometimes unavailable. Historical design, not current conditions.
// Old Al Turi DEC 336016, 2024 post-closure annual report, filed 2025-03-04:
// https://extapps.dec.ny.gov/data/DecDocs/336016/Report.HW.336016.2025-03-04.2024%20Annual%20Report%20.pdf
// Indexed p.7: consultant explicitly unable to verify verbally conveyed leachate system information.
// Treat those statements as reported/unverified until original records and measurement lineage checked.
// Chiquita Canyon: https://www.epa.gov/ca/chiquita-canyon-landfill
// These are distinct cases, not evidence of identical mechanisms or present safety.
// No private correspondence, portal URLs, personal identifiers, or request receipts in public source.
// Full source capture, original experiment recovery and real mission admission remain held.
// Strict synthetic comparator only: not a real observation parser, risk score, or safety decision.
// Same unit alone is insufficient; metric, method, medium, extent, period and evidence grade matter.
// No unit conversion, interpolation, cross-period extrapolation, numerical site claims, or field operations.
// Run node systemia/circular-recovery/etlf-cross-site.proof.mjs
function proof(){
 const dims=["metric","unit","method","medium","spatialScope","periodBasis","qualifier"];
 function classify(a,b){
  const valid=r=>r&&r.scope==="synthetic"&&typeof r.site==="string"&&r.site.length>0&&dims.every(k=>typeof r[k]==="string"&&r[k].length>0)&&["measured","modeled","missing","reported_unverified"].includes(r.state)&&typeof r.period==="string"&&/^\d{4}-\d{2}$/.test(r.period)&&Number(r.period.slice(5))>=1&&Number(r.period.slice(5))<=12;
  if(!valid(a)||!valid(b))throw Error("invalid_fixture");
  const blockers=dims.filter(k=>a[k]!==b[k]);
  if(a.state!=="measured"||b.state!=="measured")blockers.push("evidence_state");
  if(a.qualifier!=="exact"||b.qualifier!=="exact")blockers.push("nonexact");
  if(!Number.isFinite(a.value)||!Number.isFinite(b.value)||a.value<0||b.value<0)blockers.push("measurement_missing");
  if(a.period!==b.period)blockers.push("period_mismatch");
  if(a.site===b.site)blockers.push("not_cross_site");
  return {comparableFixture:blockers.length===0,blockers,delta:blockers.length===0?b.value-a.value:null,siteSafety:null,causalInference:null,fieldAuthority:false};
 }
 const a={scope:"synthetic",site:"A",metric:"leachate_flow",unit:"volume/time",method:"fixture_method",medium:"leachate",spatialScope:"whole_site",periodBasis:"weekly_mean",qualifier:"exact",state:"measured",period:"2020-01",value:10},b={...a,site:"B",value:12};
 const variants=[["metric","temperature"],["unit","other_unit"],["method","other_method"],["medium","gas"],["spatialScope","single_well"],["periodBasis","annual_total"],["qualifier","approximate"],["state","reported_unverified"],["state","modeled"],["state","missing"],["period","2020-02"],["value",null],["value",-1],["site","A"]];
 let assertions=0;const check=(ok)=>{if(!ok)throw Error("proof_failed");assertions++};
 const good=classify(a,b);check(good.comparableFixture);check(good.delta===2);check(good.siteSafety===null&&good.causalInference===null&&!good.fieldAuthority);
 for(const [k,v] of variants){const r=classify(a,{...b,[k]:v});check(!r.comparableFixture);check(r.delta===null&&r.blockers.length>0);check(r.siteSafety===null&&r.causalInference===null&&!r.fieldAuthority);}
 const multi=classify(a,{...b,method:"other",period:"2020-02",state:"modeled"});check(multi.blockers.length===3);check(multi.delta===null);
 for(const bad of [{...b,scope:"actual"},{...b,period:"2020-13"},null]){let rejected=false;try{classify(a,bad)}catch{rejected=true}check(rejected);}
 return {schema:"evercraft.circular-recovery.etlf-cross-site-proof.v1",syntheticComparisons:1+variants.length+1,invalidFixtures:3,assertions,comparable:1,held:variants.length+1,siteCalibrated:false,rawSiteDataAcquired:false,fieldAuthority:false,missionAdmitted:false};
}
console.log(JSON.stringify(proof(),null,2));
