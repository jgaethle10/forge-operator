// NIH Kidney AI research continuity inside the existing Kaidance company tick.
// This is a source/readback adapter, not a scheduler or experiment runner.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

const sha=value=>'sha256:'+createHash('sha256').update(value).digest('hex');
const held=reason=>({
 schema:'evercraft.kaidance.kidney-ai-source-review.v1',
 status:'held_source',reason,source_registry_verified:false,
 mission_key:'nih-kidney-ai-discovery-2027',lane_key:'science-research',
 experiment_status:null,result_verified:false,open_kpmp_only_verified:false,
 patient_level_holdout_verified:false,expert_review_complete:false,
 independent_replication_complete:false,clinical_significance_claimed:false,
 novel_biological_finding_claimed:false,submission_made:false,
 review_candidates:[]
});
function safeRead(root,relative,maxBytes){
 const file=path.join(root,relative);
 if(!fs.existsSync(file))throw Error('missing_'+relative);
 const stat=fs.lstatSync(file);
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size<2||stat.size>maxBytes)
  throw Error('unsafe_'+relative);
 const raw=fs.readFileSync(file,'utf8');
 return {value:JSON.parse(raw),fingerprint:sha(raw)};
}
export function inspectKidneyAiRegistry(registry,result,now=new Date(),fingerprints={}){
 const clock=new Date(now);
 if(!Number.isFinite(clock.getTime()))return held('invalid_clock');
 const c=registry?.competition,e=registry?.eligibility,d=registry?.data_policy,
  x=registry?.experiment,n=registry?.next_action,a=registry?.authority;
 if(registry?.schema!=='evercraft.kaidance.kidney-ai-continuity.v1'||
  registry?.mission_key!=='nih-kidney-ai-discovery-2027'||
  registry?.lane_key!=='science-research'||registry?.heartbeat_seconds!==300||
  c?.official_url!=='https://www.nih.gov/challenges/kidney-artificial-intelligence-discovery-challenge-nebulae-nephrons'||
  c?.hero_x_url!=='https://www.herox.com/KidneyAI'||c?.submission_deadline!=='2027-04-29'||
  c?.final_submission_authorized!==false||e?.intended_competitor!=='Evercraft LLC'||
  e?.registration_type!=='Entity'||e?.state!=='documentary_verification_required'||
  e?.prize_eligibility_asserted!==false||d?.kpmp_only!==true||d?.open_access_only!==true||
  d?.controlled_data_allowed!==false||d?.patient_level_separation_required!==true||
  x?.mission!=='KIDNEY-001'||x?.status!=='open_kpmp_pilot_complete'||
  x?.patient_level_holdout!==true||x?.expert_review_complete!==false||
  x?.independent_replication_complete!==false||x?.clinical_significance_claimed!==false||
  x?.novel_biological_finding_claimed!==false||
  n?.work_key!=='kidney:001:expert-review-and-expansion'||n?.priority!==1||
  n?.automatic_execution!==false||n?.external_outreach_authorized!==false||
  !a||Object.values(a).some(value=>value!==false)||
  !/^sha256:[0-9a-f]{64}$/.test(fingerprints.registry||'')||
  !/^sha256:[0-9a-f]{64}$/.test(fingerprints.result||''))return held('registry_contract_invalid');
 if(result?.schema!=='evercraft.kidney-ai.kidney-001.v1'||
  result?.mission!=='KIDNEY-001'||result?.status!=='completed_baseline_no_biological_claim'||
  result?.claims_boundary?.novel_biological_finding_claimed!==false||
  result?.claims_boundary?.clinical_significance_claimed!==false||
  result?.claims_boundary?.diagnostic_use_authorized!==false||
  result?.claims_boundary?.expert_pathology_review_completed!==false||
  result?.data?.all_access_open!==true||result?.data?.controlled_data_used!==false||
  result?.data?.development_participants<1||result?.data?.holdout_participants<1||
  !/^sha256:[0-9a-f]{64}$/.test(result?.result_ref||''))return held('result_contract_invalid');
 return {
  schema:'evercraft.kaidance.kidney-ai-source-review.v1',
  status:'open_kpmp_pilot_registered_expert_review_required',
  observed_at:clock.toISOString(),heartbeat_seconds:300,
  mission_key:registry.mission_key,lane_key:registry.lane_key,
  source_registry_verified:true,source_registry_fingerprint:fingerprints.registry,
  result_verified:true,result_fingerprint:fingerprints.result,
  result_ref:result.result_ref,experiment_status:x.status,
  slides_analyzed:result.data.slides,participants_analyzed:result.data.participants,
  open_kpmp_only_verified:true,controlled_data_used:false,
  patient_level_holdout_verified:true,expert_review_complete:false,
  independent_replication_complete:false,clinical_significance_claimed:false,
  novel_biological_finding_claimed:false,diagnostic_use_authorized:false,
  submission_made:false,paid_compute_authorized:false,
  eligibility_state:e.state,prize_eligibility_asserted:false,
  review_candidates:[{
   work_key:n.work_key,lane_key:'science-research',priority:n.priority,
   action:n.action,authority:'founder_review_required',
   evidence_ref:'source:'+x.result_summary,execution_authorized:false,
   external_outreach_authorized:false,submission_authorized:false,
   clinical_claim_authorized:false
  }]
 };
}
export function reviewKidneyAiResearchSource({root='.',now=new Date()}={}){
 try{
  const registry=safeRead(root,'registry/kaidance-kidney-ai-continuity.v1.json',128*1024);
  const result=safeRead(root,'docs/research/kidney-ai/KIDNEY-001-RESULTS.json',512*1024);
  return inspectKidneyAiRegistry(registry.value,result.value,now,{
   registry:registry.fingerprint,result:result.fingerprint
  });
 }catch(error){return held(String(error?.message||error).slice(0,120))}
}
