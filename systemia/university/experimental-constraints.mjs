import {createHash} from "node:crypto";

// Bounded, explicit geometry contract. Never infer structured facts from prose.
// These checks establish only consistency of declared values, not scientific truth.
const FIELDS=["area_cm2","depth_cm","volume_cm3"];
const METRICS=["mass_loss_rate_g_per_h","areal_flux_g_per_h_cm2"];
const KEYS=["schema","geometry","factors","conditions","metrics","replicates_per_condition","environment"];
const ENV=["temperature","humidity","airflow"];
const positive=n=>typeof n==="number"&&Number.isFinite(n)&&n>0&&n<=1e12&&n>=1e-9;
const plain=x=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
const exact=(x,keys)=>plain(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const near=(a,b)=>Math.abs(a-b)<=1e-8*Math.max(Math.abs(a),Math.abs(b),1e-12);
const hash=s=>"sha256:"+createHash("sha256").update(s).digest("hex");

export function validateExperimentalPlan(plan){
 if(!exact(plan,KEYS)||plan.schema!=="evercraft.research.experimental-plan.v1"||plan.geometry!=="vertical_sided_water_container")throw Error("unsupported_plan_contract");
 if(!exact(plan.factors,FIELDS)||!FIELDS.every(k=>["fixed","varied","derived","unknown"].includes(plan.factors[k])))throw Error("invalid_factor_declarations");
 if(!Array.isArray(plan.conditions)||plan.conditions.length<2||plan.conditions.length>32||!plan.conditions.every(c=>exact(c,FIELDS)&&FIELDS.every(k=>positive(c[k]))))throw Error("invalid_conditions");
 if(!Array.isArray(plan.metrics)||plan.metrics.length>METRICS.length||new Set(plan.metrics).size!==plan.metrics.length||!plan.metrics.every(m=>METRICS.includes(m)))throw Error("invalid_metrics");
 if(!Number.isInteger(plan.replicates_per_condition)||plan.replicates_per_condition<1||plan.replicates_per_condition>10000)throw Error("invalid_replicate_count");
 if(!exact(plan.environment,ENV)||!ENV.every(k=>["controlled","monitored","unknown"].includes(plan.environment[k])))throw Error("invalid_environment");
 const findings=[];
 const add=(code,severity,detail)=>findings.push({code,severity,detail});
 const f=plan.factors;
 if(f.area_cm2==="varied"&&f.depth_cm==="fixed"&&f.volume_cm3==="fixed")add("GEOMETRY_COUPLING","error","V=A*h: varying area while holding both volume and depth fixed is impossible for the declared geometry.");
 for(const [i,c] of plan.conditions.entries()){
  if(!near(c.area_cm2*c.depth_cm,c.volume_cm3))add("GEOMETRY_VALUE_MISMATCH","error","Condition "+(i+1)+" violates V=A*h in declared centimetre units.");
 }
 for(const key of FIELDS){
  const values=plan.conditions.map(c=>c[key]);
  const varies=!near(Math.min(...values),Math.max(...values));
  if((f[key]==="fixed"&&varies)||(f[key]==="varied"&&!varies))add("FACTOR_DECLARATION_MISMATCH","error",key+" does not match its declared factor behavior.");
  if(f[key]==="unknown")add("FACTOR_UNKNOWN","hold",key+" has no declared experimental role.");
 }
 if(f.area_cm2!=="varied")add("AREA_NOT_VARIED","hold","This contract cannot compare an area intervention unless area is varied.");
 if(f.depth_cm!=="fixed")add("DEPTH_CONFOUND_REVIEW","hold","Depth is not declared fixed. An independent depth intervention or justified analysis is needed before an isolated area effect can be claimed.");
 if(!METRICS.every(m=>plan.metrics.includes(m)))add("METRIC_DISTINCTION_MISSING","hold","Specify total mass loss per time and mass loss per time per exposed area separately.");
 if(plan.replicates_per_condition<2)add("REPLICATION_MISSING","hold","At least two independently assigned units per condition are needed to estimate within-condition variability; adequate sample size is not established by this check.");
 for(const key of ENV)if(plan.environment[key]!=="controlled")add("ENVIRONMENT_NOT_CONTROLLED","hold",key+" is not declared controlled; independent variation or a justified analysis is required.");
 const normalized={schema:plan.schema,geometry:plan.geometry,factors:Object.fromEntries(FIELDS.map(k=>[k,f[k]])),conditions:plan.conditions.map(c=>Object.fromEntries(FIELDS.map(k=>[k,c[k]]))),metrics:[...plan.metrics].sort(),replicates_per_condition:plan.replicates_per_condition,environment:Object.fromEntries(ENV.map(k=>[k,plan.environment[k]]))};
 const core={schema:"evercraft.research.constraint-review.v1",rule_set:"water_geometry_v1",input_sha256:hash(JSON.stringify(normalized)),status:findings.some(x=>x.severity==="error")?"inconsistent":findings.length?"review_required":"declared_constraints_consistent",findings,scientific_validation:"not_performed",human_verified:false,external_side_effects_authorized:false};
 return {...core,receipt_hash:hash(JSON.stringify(core))};
}

// Explicit measured or synthetic mass inputs; no claim about their provenance.
export function calculateEvaporationMetrics({mass_loss_g,duration_h,area_cm2}={}){
 if(!positive(duration_h)||!positive(area_cm2)||typeof mass_loss_g!=="number"||!Number.isFinite(mass_loss_g)||mass_loss_g<0||mass_loss_g>1e12)throw Error("invalid_metric_inputs");
 const rate=mass_loss_g/duration_h;
 return {mass_loss_rate_g_per_h:rate,areal_flux_g_per_h_cm2:rate/area_cm2};
}
