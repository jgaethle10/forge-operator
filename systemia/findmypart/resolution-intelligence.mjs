// Reconstructed from the archived FindMyPart FunctionalRequirement, SourceEvidence,
// ResolutionAttempt and SolvedCase contracts. Pure evaluation; no runtime/provider authority.
const TYPES=new Set(['MECHANICAL','ELECTRICAL','ELECTRONIC','HYDRAULIC','PNEUMATIC','THERMAL','STRUCTURAL','SEALING','CONTROL','COSMETIC','OTHER']);
const CLASSES=['S0_COSMETIC','S1_FUNCTIONAL','S2_SAFETY_CRITICAL','S3_PROHIBITED'];
const TRACKS=['original','interchange','salvage','repair','cad_fabrication','engineered_substitute'];
const HAZARD=/\b(?:fuel|gasoline|carburetor|brakes?|steering|airbags?|high voltage|mains voltage|pressure|potable water|load bearing|aircraft|life support|shower valve|shower cartridge)\b/i;
function bounded(v,n=300){return typeof v==='string'?v.normalize('NFKC').trim().slice(0,n):''}
function id(v){if(typeof v!=='string'||! /^[A-Za-z0-9_-]{1,100}$/.test(v))throw Error('invalid_reference');return v}
function facts(v){
 if(v===undefined)return [];
 if(!Array.isArray(v)||v.length>40)throw Error('bounded_requirements_required');
 const seen=new Set();
 return v.map(f=>{
  const key=id(f.key);
  if(seen.has(key))throw Error('duplicate_requirement');
  seen.add(key);
  const value=bounded(f.value);
  if(!value)return {key,value:null,state:'unknown',source_ref:null};
  if(!['reported','observed','documented'].includes(f.state))throw Error('fact_provenance_required');
  return {key,value,state:f.state,source_ref:id(f.source_ref)};
 });
}
export function buildFunctionalRequirements(recovery,input={}){
 if(recovery?.schema!=='evercraft.findmypart.recovery-case.v1')throw Error('recovery_case_required');
 const declared=input.safety_class??'S1_FUNCTIONAL';
 if(!CLASSES.includes(declared))throw Error('invalid_safety_class');
 const hazardous=recovery.safety?.review_required===true||HAZARD.test([recovery.description,recovery.equipment,input.function_statement].join(' '));
 const safety=CLASSES[Math.max(CLASSES.indexOf(declared),hazardous?2:1)];
 const statement=bounded(input.function_statement,900);
 const statementRef=statement?id(input.function_source_ref):null;
 const requirements=facts(input.requirements);
 return {schema:'evercraft.findmypart.functional-requirements.v1',requirement_type:TYPES.has(input.requirement_type)?input.requirement_type:'OTHER',
  function_statement:statement||null,function_source_ref:statementRef,
  safety_class:safety,requirements,missing_keys:requirements.filter(f=>f.state==='unknown').map(f=>f.key),
  definition_complete:false,fitment_verified:false,
  next_checks:statement?['Confirm interfaces, dimensions, loads, material and environment from evidence.']:['Establish what the component must do before comparing substitutes.']};
}
export function assessResolutionCandidate(profile,candidate,evidence=[]){
 if(profile?.schema!=='evercraft.findmypart.functional-requirements.v1'||!CLASSES.includes(profile.safety_class))throw Error('functional_profile_required');
 const candidateId=id(candidate?.candidate_id);
 if(!TRACKS.includes(candidate.track))throw Error('invalid_recovery_track');
 if(!Array.isArray(evidence)||evidence.length>100)throw Error('bounded_evidence_required');
 const seen=new Set(),support=new Set(),contradictions=new Set();
 const known=new Set(profile.requirements.map(f=>f.key));
 for(const row of evidence){
  if(row?.candidate_id!==candidateId)continue;
  const ref=id(row.evidence_id);
  if(seen.has(ref))throw Error('duplicate_evidence');
  seen.add(ref);
  if(!known.has(row.requirement_key))continue;
  if(row.decision==='CONTRADICTED'&&row.reviewed===true)contradictions.add(row.requirement_key);
  if(row.decision==='SUPPORTS_RESOLUTION'&&row.reviewed===true&&bounded(row.review_notes).length>=8&&['CORROBORATED','VERIFIED'].includes(row.verification_status))support.add(row.requirement_key);
 }
 const unverified=profile.requirements.filter(f=>f.state==='unknown'||!support.has(f.key)).map(f=>f.key);
 const state=profile.safety_class==='S3_PROHIBITED'?'prohibited':contradictions.size?'contradicted':
  !profile.function_statement||!profile.requirements.length||unverified.length?'needs_evidence':'candidate_for_qualified_review';
 return {schema:'evercraft.findmypart.resolution-review.v1',candidate_id:candidateId,track:candidate.track,state,
  missing_requirement_evidence:unverified,contradicted_requirements:[...contradictions],supporting_requirement_count:support.size,
  qualified_review_required:profile.safety_class==='S2_SAFETY_CRITICAL'||['cad_fabrication','engineered_substitute'].includes(candidate.track),
  identity_verified:false,fitment_verified:false,repair_confirmed:false,solved_case_eligible:false,purchase_authorized:false,fabrication_authorized:false};
}
// A source review or proposed repair is not an actual repair outcome.
// External outcome evidence must be authenticated by the caller before persistence.
export function assessOutcomeReadiness(review,outcome={}){
 if(review?.schema!=='evercraft.findmypart.resolution-review.v1')throw Error('resolution_review_required');
 const worked=outcome.status==='WORKED'&&outcome.installed_and_function_tested===true&&
  bounded(outcome.validation_notes).length>=12&&typeof outcome.test_receipt_ref==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(outcome.test_receipt_ref);
 const eligible=review.state==='candidate_for_qualified_review'&&worked&&(!review.qualified_review_required||
  (typeof outcome.qualified_review_ref==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(outcome.qualified_review_ref)));
 return {state:eligible?'outcome_receipt_requires_authentication':'outcome_evidence_incomplete',receipt_shape_complete:eligible,
  repaired_verified:false,solved_case_written:false,memory_reuse_authorized:false};
}
