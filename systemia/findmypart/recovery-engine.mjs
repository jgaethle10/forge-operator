// FindMyPart universal recovery planning v1.
// Evidence-first orchestration contract. No supplier searching or CAD analysis is claimed.
const PATHS=['original','interchange','salvage','cad_fabrication','repair','engineered_substitute'];
const SAFETY=/\b(brake|steering|airbag|seatbelt|seat belt|pressure vessel|gas valve|propeller|rotor|critical load|life support|medical implant|high voltage|battery pack|potable water|hot water|pressure[- ]bearing|pressure relief|shower valve|mixing valve|hydraulic|fuel line|load[- ]bearing|electrical mains|mains voltage)\b/i;
const text=(v,n)=>String(v??'').normalize('NFKC').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,n);
export function createRecoveryCase(input={}){
 const description=text(input.description,2000),equipment=text(input.equipment,300);
 const refs=(Array.isArray(input.references)?input.references:[]).slice(0,12).map(x=>({
  kind:['photo','manual','video','audio','measurement','cad','part_number'].includes(x?.kind)?x.kind:'other',
  label:text(x?.label,140),reference:text(x?.reference,300)
 })).filter(x=>x.label||x.reference);
 if(description.length<3&&!refs.length)throw Error('part_description_or_evidence_required');
 const safetyReview=SAFETY.test(description+' '+equipment);
 return {schema:'evercraft.findmypart.recovery-case.v1',
  description,equipment,references:refs,
  identification:{state:'unknown',candidate_part_numbers:[],observations:[]},
  safety:{review_required:safetyReview,reason:safetyReview?'Potential safety-critical application':'Use and loading not yet established'},
  tracks:PATHS.map(type=>({type,status:'not_searched',candidates:[]})),
  source_count:0,fulfillment:'not_authorized',
  note:'No inventory, compatibility, CAD manufacturability or replacement availability is established.'};
}
export function addRecoveryEvidence(recovery,{track,url,claim,sourceType='external_listing'}={}){
 if(!recovery||recovery.schema!=='evercraft.findmypart.recovery-case.v1')throw Error('invalid_case');
 if(!PATHS.includes(track))throw Error('invalid_recovery_track');
 let parsed;try{parsed=new URL(url)}catch{throw Error('source_url_required')}
 if(parsed.protocol!=='https:'||parsed.username||parsed.password)throw Error('https_public_evidence_required');
 const hostname=parsed.hostname.toLowerCase();
 if(hostname==='localhost'||hostname.endsWith('.local')||hostname.endsWith('.localhost')||
  /^127\.|^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(hostname))
  throw Error('private_source_not_allowed');
 const assertion=text(claim,800);
 if(assertion.length<5)throw Error('source_claim_required');
 const next=structuredClone(recovery);
 const target=next.tracks.find(t=>t.type===track);
 if(target.candidates.length>=40)throw Error('track_candidate_limit');
 if(target.candidates.some(c=>c.url===parsed.href))throw Error('duplicate_source');
 target.status='leads_recorded';
 // New evidence invalidates the prior review; it must be reconciled again.
 delete target.research_review;
 target.candidates.push({url:parsed.href,claim:assertion,source_type:text(sourceType,80),
  identity:'unverified',fitment:'unverified',availability:'unverified',manufacturability:'unverified',
  safety_review_required:next.safety.review_required});
 next.source_count=next.tracks.reduce((n,t)=>n+t.candidates.length,0);
 return next;
}
// A bounded, operator-reported research disposition, never independent verification.
// Existing recorded leads and search sources are separate: a search page is not
// inventory, and a negative search is not proof that a part does not exist.
const DISPOSITIONS=['leads_for_review','no_lead_in_scope','blocked','not_applicable','pending'];
const CHECKS={
 original:['identity','fitment','availability'],
 interchange:['identity','fitment','supersession','availability'],
 salvage:['identity','fitment','condition','availability'],
 repair:['failure_mode','repair_method','condition','qualified_review'],
 cad_fabrication:['identity','dimensions','material','tolerance','use_conditions','design_rights','qualified_review'],
 engineered_substitute:['identity','fitment','material','use_conditions','failure_mode','qualified_review']
};
const STATES=['not_checked','evidence_candidate','conflicting','not_applicable'];
function reviewTrack(recovery,type){
 if(recovery?.schema!=='evercraft.findmypart.recovery-case.v1'||!PATHS.includes(type)||
  !Array.isArray(recovery.tracks)||recovery.tracks.length!==PATHS.length||
  PATHS.some(p=>recovery.tracks.filter(x=>x?.type===p).length!==1))throw Error('invalid_case');
 const track=recovery.tracks.find(x=>x.type===type);
 if(!Array.isArray(track.candidates))throw Error('invalid_case');
 return track;
}
function searchSource(raw){
 let u;try{u=new URL(raw)}catch{throw Error('search_source_url_required')}
 // These are recorded references only. Do not fetch them from this module.
 // Require a DNS-style public reference rather than IP literals or local names.
 const h=u.hostname.toLowerCase();
 if(u.protocol!=='https:'||u.username||u.password||!h.includes('.')||
  !/^[a-z0-9.-]+$/.test(h)||/^[0-9.]+$/.test(h)||
  /\.(?:local|localhost|internal|test|invalid|onion|home|lan)$/.test(h)||
  h==='localhost')throw Error('https_public_search_reference_required');
 return u.href;
}
export function recordRecoveryTrackReview(recovery,{track,disposition,scope,reviewedAt,searchSources=[],checks={},nextAction}={}){
 const current=reviewTrack(recovery,track);
 if(!DISPOSITIONS.includes(disposition))throw Error('invalid_research_disposition');
 const boundedScope=text(scope,600),action=text(nextAction,600);
 if(boundedScope.length<8||action.length<5||typeof reviewedAt!=='string'||
  !Number.isFinite(Date.parse(reviewedAt)))throw Error('review_scope_time_action_required');
 if(!Array.isArray(searchSources)||searchSources.length>30)throw Error('invalid_search_sources');
 const sources=[...new Set(searchSources.map(searchSource))];
 if(disposition==='no_lead_in_scope'&&(!sources.length||current.candidates.length))
  throw Error('negative_search_requires_sources_and_no_recorded_leads');
 if(disposition==='leads_for_review'&&!current.candidates.length)throw Error('recorded_leads_required');
 if(disposition==='not_applicable'&&current.candidates.length)throw Error('existing_leads_require_review');
 if(!checks||typeof checks!=='object'||Array.isArray(checks)||
  Object.keys(checks).some(k=>!CHECKS[track].includes(k)))throw Error('invalid_check_set');
 const evidenceChecks=CHECKS[track].map(key=>{
  const v=checks[key]??{state:'not_checked'};
  if(!STATES.includes(v?.state)||Object.keys(v).some(k=>!['state','candidate_url','note'].includes(k)))
   throw Error('invalid_check_state');
  const note=text(v.note,500);
  let candidate_url=null;
  if(v.state==='evidence_candidate'||v.state==='conflicting'){
   candidate_url=searchSource(v.candidate_url);
   if(!current.candidates.some(x=>x.url===candidate_url)||note.length<5)
    throw Error('check_requires_recorded_candidate_and_note');
  }else if(v.candidate_url!==undefined)throw Error('unexpected_candidate_url');
  if(v.state==='not_applicable'&&note.length<5)throw Error('not_applicable_reason_required');
  return {key,state:v.state,candidate_url,note};
 });
 const next=structuredClone(recovery),target=next.tracks.find(x=>x.type===track);
 target.research_review={disposition,scope:boundedScope,reviewed_at:new Date(reviewedAt).toISOString(),
  search_sources:sources,checks:evidenceChecks,next_action:action,
  independent_verification:false,ordering_authorized:false,fabrication_authorized:false};
 target.status=disposition;
 return next;
}
export function buildRecoveryReviewMatrix(recovery){
 reviewTrack(recovery,PATHS[0]);
 const rows=PATHS.map(type=>{
  const t=reviewTrack(recovery,type),r=t.research_review;
  // No display of private input or reference details in the matrix.
  // Even all evidence-candidate checks remain reported, not confirmed.
  const checks=CHECKS[type].map(key=>({key,state:r?.checks?.find(x=>x.key===key)?.state||'not_checked'}));
  return {type,disposition:r?.disposition||t.status,reported_search_sources:r?.search_sources?.length||0,
   candidate_count:t.candidates.length,checks,
   unresolved_check_count:checks.filter(x=>x.state==='not_checked'||x.state==='conflicting').length,
   requires_qualified_review:['repair','cad_fabrication','engineered_substitute'].includes(type)||recovery.safety?.review_required===true,
   independent_verification:false,ordering_authorized:false,fabrication_authorized:false};
 });
 return {schema:'evercraft.findmypart.recovery-review-matrix.v1',tracks:rows,
  reported_track_reviews:rows.filter(x=>DISPOSITIONS.includes(x.disposition)&&x.disposition!=='pending').length,
  all_tracks_have_reported_dispositions:rows.every(x=>DISPOSITIONS.includes(x.disposition)),
  safety_review_required:recovery.safety?.review_required===true,
  outcome:'independent_evidence_and_qualified_review_required',fitment_verified:false,
  availability_verified:false,manufacturability_verified:false,fulfillment_authorized:false};
}

export function summarizeRecovery(recovery){
 if(!recovery||recovery.schema!=='evercraft.findmypart.recovery-case.v1')throw Error('invalid_case');
 return {tracks:recovery.tracks.map(t=>({type:t.type,status:t.status,leads:t.candidates.length})),
  safety_review_required:recovery.safety.review_required,source_count:recovery.source_count,
  outcome:recovery.source_count?'unverified_leads_for_review':'no_search_completed',
  recommendation:'Confirm identity, dimensions, compatibility and safety before ordering, printing or adapting.'};
}
