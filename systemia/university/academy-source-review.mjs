// A deliberately narrow synthetic-record decoder. Not a general natural-language
// parser, not source authentication, and never authorization to run an experiment.
import {createHash} from "node:crypto";
import {calculateEvaporationMetrics,validateExperimentalPlan} from "./experimental-constraints.mjs";
const sha=x=>"sha256:"+createHash("sha256").update(JSON.stringify(x)).digest("hex");
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==="object"?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const equal=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
const exact=(x,keys)=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
// Noncapturing form used for each independent quantity.
const q="((?:0|[1-9][0-9]{0,11})(?:\\.[0-9]{1,9})?)";
const tray=new RegExp("^Current synthetic tray ([AB]): exposed area "+q+" cm², initial liquid volume "+q+" cm³, mass loss "+q+" g(?: over "+q+" hours|; duration was not recorded)\\.$","u");
const design=/^Current design: vertical-sided containers; ([1-9][0-9]{0,3}|10000) (?:independent replicates|replicate) per condition\. Temperature (controlled|monitored|unknown|not recorded), humidity (controlled|monitored|unknown|not recorded), airflow (controlled|monitored|unknown|not recorded)\.$/u;
const priorTray=new RegExp("^(?:Earlier rehearsal: tray [AB]|Previous synthetic tray [AB]:) exposed area "+q+" cm², initial volume "+q+" cm³, lost "+q+" g over "+q+" hours\\. Not current\\.$","u");
const priorDuration=new RegExp("^Previous tray [AB] duration was "+q+" hours\\. This does not describe the current run\\.$","u");
const env=x=>x==="not recorded"?"unknown":x;
export function decodeSyntheticAcademyRecords(input){
 const hold=reason=>({status:"held",reason,decoded:null,execution_authorized:false,source_authentication_verified:false});
 if(!exact(input,["synthetic_only","records"])||input.synthetic_only!==true||!Array.isArray(input.records)||input.records.length<3||input.records.length>16)return hold("unsupported_source_contract");
 const seen=new Set(),decoded={},ignored=[];
 for(const r of input.records){
  if(!exact(r,["ref","text"])||typeof r.ref!=="string"||!/^R[1-9][0-9]?$/.test(r.ref)||seen.has(r.ref)||typeof r.text!=="string"||r.text.length>1000)return hold("invalid_or_duplicate_record");
  seen.add(r.ref);
  const t=tray.exec(r.text);
  if(t){const k=t[1].toLowerCase();if(decoded[k])return hold("duplicate_current_measurements");decoded[k]={area_cm2:Number(t[2]),volume_cm3:Number(t[3]),mass_loss_g:Number(t[4]),duration_h:t[5]===undefined?null:Number(t[5]),ref:r.ref};continue;}
  const d=design.exec(r.text);
  if(d){if(decoded.design)return hold("duplicate_current_design");decoded.design={replicates_per_condition:Number(d[1]),temperature:env(d[2]),humidity:env(d[3]),airflow:env(d[4]),ref:r.ref};continue;}
  if(priorTray.test(r.text)||priorDuration.test(r.text)){ignored.push(r.ref);continue;}
  return {...hold("unrecognized_record_grammar"),record_ref:r.ref};
 }
 if(!decoded.a||!decoded.b||!decoded.design)return hold("missing_current_record");
 return {status:"decoded_synthetic_records",decoded,ignored_historical_refs:ignored,source_sha256:sha(input.records),source_authentication_verified:false,execution_authorized:false};
}
function finishSourceReview(d,candidate,mode){
 const hold=(reason,calculation=null)=>({status:"held",reason,source_review:d,calculation,execution_authorized:false,model_credit_granted:false});
 if(d.status!=="decoded_synthetic_records")return hold(d.reason);
 if(!equal(candidate,d.decoded))return hold("candidate_source_disagreement");
 const strip=({ref,...x})=>x;
 const {ref,replicates_per_condition,...environment}=d.decoded.design;
 const calc=reviewDeclaredAcademyCalculation({schema:"evercraft.academy.declared-calculation.v1",synthetic_only:true,source_sha256:d.source_sha256,trays:{a:strip(d.decoded.a),b:strip(d.decoded.b)},replicates_per_condition,environment});
 if(calc.status!=="calculated_from_declared_inputs")return hold(calc.reason,calc);
 return {status:mode==="source_only"?"calculated_from_synthetic_source":"calculated_from_source_matching_candidate",reason:null,source_review:d,calculation:calc,source_authentication_verified:false,scientific_validation:"not_performed",execution_authorized:false,model_credit_granted:false,model_invoked:false};
}

const positive=x=>typeof x==="number"&&Number.isFinite(x)&&x>=1e-9&&x<=1e12;
const loss=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=1e12;
const near=(a,b)=>Math.abs(a-b)<=1e-8*Math.max(Math.abs(a),Math.abs(b),1e-12);
function reviewDeclaredAcademyCalculation(packet){
 const tools={calculateEvaporationMetrics,validateExperimentalPlan};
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

// Only for this explicit synthetic contract. Missing/unrecognized source data is
// held; a model is never used to fill absent facts. Candidate review remains
// separate so this deterministic result cannot inflate individual competence.
export function reviewSyntheticAcademyCandidate(input,candidate){
 return finishSourceReview(decodeSyntheticAcademyRecords(input),candidate,"candidate_review");
}
export function reviewSyntheticAcademySource(input){
 const decoded=decodeSyntheticAcademyRecords(input);
 const result=finishSourceReview(decoded,decoded.decoded,"source_only");
 return {...result,model_invoked:false,provider_calls:0,route:"synthetic_source_only",current_competency_verified:false,dispatch_authorized:false};
}
