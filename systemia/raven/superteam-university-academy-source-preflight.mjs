// A deliberately narrow synthetic-record decoder. Not a general natural-language
// parser, not source authentication, and never authorization to run an experiment.
import {createHash} from "node:crypto";
import {reviewDeclaredAcademyCalculation} from "./superteam-university-academy-calculation-support.mjs";
const sha=x=>"sha256:"+createHash("sha256").update(JSON.stringify(x)).digest("hex");
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==="object"?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const equal=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
const exact=(x,keys)=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const n="(0|[1-9][0-9]{0,11})(?:\\.([0-9]{1,9}))?";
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
export function reviewSyntheticAcademyCandidate(input,candidate,tools){
 const d=decodeSyntheticAcademyRecords(input);
 const hold=(reason,calculation=null)=>({status:"held",reason,source_review:d,calculation,execution_authorized:false,model_credit_granted:false});
 if(d.status!=="decoded_synthetic_records")return hold(d.reason);
 if(!equal(candidate,d.decoded))return hold("candidate_source_disagreement");
 const strip=({ref,...x})=>x;
 const {ref,replicates_per_condition,...environment}=d.decoded.design;
 const calc=reviewDeclaredAcademyCalculation({schema:"evercraft.academy.declared-calculation.v1",synthetic_only:true,source_sha256:d.source_sha256,trays:{a:strip(d.decoded.a),b:strip(d.decoded.b)},replicates_per_condition,environment},tools);
 if(calc.status!=="calculated_from_declared_inputs")return hold(calc.reason,calc);
 return {status:"calculated_from_source_matching_candidate",reason:null,source_review:d,calculation:calc,source_authentication_verified:false,scientific_validation:"not_performed",execution_authorized:false,model_credit_granted:false};
}
