// Research-only adapter over the existing Academy calculator and constraint validator.
// The caller supplies reviewed typed inputs; this does not extract facts from prose.
import {createHash} from "node:crypto";
const sha=x=>"sha256:"+createHash("sha256").update(JSON.stringify(x)).digest("hex");
const exact=(x,keys)=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const positive=x=>typeof x==="number"&&Number.isFinite(x)&&x>=1e-9&&x<=1e12;
const loss=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=1e12;
const near=(a,b)=>Math.abs(a-b)<=1e-8*Math.max(Math.abs(a),Math.abs(b),1e-12);
export function reviewDeclaredAcademyCalculation(packet,tools){
 const hold=reason=>({status:"held",reason,values:null,execution_authorized:false});
 if(!exact(packet,["schema","synthetic_only","source_sha256","trays","replicates_per_condition","environment"])||packet.schema!=="evercraft.academy.declared-calculation.v1"||packet.synthetic_only!==true||!/^sha256:[a-f0-9]{64}$/.test(packet.source_sha256))return hold("invalid_research_scope");
 const {trays,environment,replicates_per_condition:n}=packet;
 if(!exact(trays,["a","b"])||!Object.values(trays).every(t=>exact(t,["area_cm2","volume_cm3","mass_loss_g","duration_h"])&&positive(t.area_cm2)&&positive(t.volume_cm3)&&positive(t.duration_h)&&loss(t.mass_loss_g)))return hold("invalid_or_missing_measurements");
 if(!Number.isSafeInteger(n)||n<1||n>10000||!exact(environment,["temperature","humidity","airflow"])||!Object.values(environment).every(v=>["controlled","monitored","unknown"].includes(v)))return hold("invalid_or_missing_design_metadata");
 if(!tools||typeof tools.calculateEvaporationMetrics!=="function"||typeof tools.validateExperimentalPlan!=="function")return hold("native_tool_required");
 try{
  const a=trays.a,b=trays.b,da=a.volume_cm3/a.area_cm2,db=b.volume_cm3/b.area_cm2;
  const ma=tools.calculateEvaporationMetrics(a),mb=tools.calculateEvaporationMetrics(b);
  const values={a_rate_g_per_hour:ma.mass_loss_rate_g_per_h,b_rate_g_per_hour:mb.mass_loss_rate_g_per_h,a_flux_g_per_hour_cm2:ma.areal_flux_g_per_h_cm2,b_flux_g_per_hour_cm2:mb.areal_flux_g_per_h_cm2,a_depth_cm:da,b_depth_cm:db,depth_matched:near(da,db)};
  if(Object.values(values).some(v=>typeof v==="number"&&!Number.isFinite(v)))return hold("invalid_computed_value");
  const plan={schema:"evercraft.research.experimental-plan.v1",geometry:"vertical_sided_water_container",factors:{area_cm2:near(a.area_cm2,b.area_cm2)?"fixed":"varied",depth_cm:"derived",volume_cm3:near(a.volume_cm3,b.volume_cm3)?"fixed":"varied"},conditions:[a,b].map((t,i)=>({area_cm2:t.area_cm2,depth_cm:i?db:da,volume_cm3:t.volume_cm3})),metrics:["mass_loss_rate_g_per_h","areal_flux_g_per_h_cm2"],replicates_per_condition:n,environment};
  const constraint_review=tools.validateExperimentalPlan(plan);
  if(constraint_review.status==="inconsistent")return hold("inconsistent_declared_plan");
  const core={schema:"evercraft.academy.declared-calculation-receipt.v1",status:"calculated_from_declared_inputs",input_sha256:sha(packet),source_sha256:packet.source_sha256,values,constraint_review,isolated_causal_effect_established:false,source_authentication_verified:false,scientific_validation:"not_performed",model_credit_granted:false,execution_authorized:false};
  return {...core,receipt_hash:sha(core)};
 }catch{return hold("native_calculation_rejected")}
}
