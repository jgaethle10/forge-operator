// FindMyPart universal recovery planning v1.
// Evidence-first orchestration contract. No supplier searching or CAD analysis is claimed.
const PATHS=['original','interchange','salvage','cad_fabrication','repair','engineered_substitute'];
const SAFETY=/\b(brake|steering|airbag|seatbelt|seat belt|pressure vessel|gas valve|propeller|rotor|critical load|life support|medical implant|high voltage|battery pack|potable water|hot water|pressure[- ]bearing|pressure relief|shower valve|mixing valve|hydraulic|fuel line|load[- ]bearing|electrical mains|mains voltage)\b/i;
const text=(v,n)=>String(v??'').normalize('NFKC').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,n);
// Identity completeness is research guidance, not independent fitment evidence.
// Record only missing field names, never raw serials or buyer identifiers here.
const IDENTITY_FIELDS=Object.freeze({
 appliance:['manufacturer','model_number'],
 automotive:['year','make','model','position'],
 marine:['manufacturer','drive_family','serial_number'],
 industrial:['manufacturer','model_or_spec'],
 powersports:['manufacturer','model_type_code'],
 small_engine:['manufacturer','model_type_code'],
 aviation:['manufacturer','model_number','part_number'],
 tools:['manufacturer','model_number']
});
function suppliedIdentityField(value){
 if(typeof value!=='string'&&typeof value!=='number')return false;
 const s=String(value).trim();
 return s.length>0&&s.length<=128&&!/^(?:unknown|n\/a|na|none|null|undefined|not sure|tbd|\?+|[-]+)$/i.test(s);
}
export function reviewRecoveryIdentity(input={}){
 const raw=typeof input.identity_profile==='string'?input.identity_profile.trim().toLowerCase():'';
 const profile=Object.hasOwn(IDENTITY_FIELDS,raw)?raw:null;
 const values=input.identity_fields;
 const fields=profile?IDENTITY_FIELDS[profile]:[];
 const missing=fields.filter(k=>!values||typeof values!=='object'||Array.isArray(values)||
  !Object.hasOwn(values,k)||!suppliedIdentityField(values[k])||
  (k==='year'&&!/^\d{4}$/.test(String(values[k]).trim())));
 return {profile,state:!profile?'profile_review_required':missing.length?'identity_evidence_needed':'identity_fields_supplied_unverified',
  missing_fields:missing,fitment_verified:false,identity_verified:false,purchase_authorized:false};
}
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
  identity_review:reviewRecoveryIdentity(input),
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
  identity_review:recovery.identity_review??reviewRecoveryIdentity(),
  outcome:recovery.source_count?'unverified_leads_for_review':'no_search_completed',
  recommendation:'Confirm identity, dimensions, compatibility and safety before ordering, printing or adapting.'};
}

// Private review draft only. These are operator-supplied estimates, not
// verified quotes. Unknown cost components remain null, never free.
const COST_KEYS=['part_or_service','shipping','labor','materials_and_adaptation','tax_and_fees','removal_and_disposal'];
const MAX_MINOR=100000000;
function amountRange(v,max){
 if(v===null||v===undefined)return null;
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==2||
  !Number.isSafeInteger(v.low)||!Number.isSafeInteger(v.high)||v.low<0||v.high<v.low||v.high>max)
  throw Error('invalid_report_range');
 return {low:v.low,high:v.high};
}
function costEstimate(input,{now,candidateUrl=null}){
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('estimate_required');
 const allowed=['source_url','observed_at','valid_until','currency','basis','scope','components','downtime_hours','candidate_url'];
 if(Object.keys(input).some(k=>!allowed.includes(k)))throw Error('unexpected_estimate_field');
 if(!['USD','CAD','EUR','GBP','AUD','NZD'].includes(input.currency))throw Error('unsupported_estimate_currency');
 const source=searchSource(input.source_url);
 const observed=Date.parse(input.observed_at),expiry=Date.parse(input.valid_until);
 if(!Number.isFinite(observed)||observed>now||!Number.isFinite(expiry)||expiry<observed)
  throw Error('estimate_time_required');
 if(!['supplier_reported','installer_reported','operator_modeled'].includes(input.basis))
  throw Error('estimate_basis_required');
 const scope=text(input.scope,500);
 if(scope.length<8)throw Error('estimate_scope_required');
 if(candidateUrl){
  if(searchSource(input.candidate_url)!==candidateUrl)throw Error('estimate_candidate_mismatch');
 }else if(input.candidate_url!==undefined)throw Error('replacement_baseline_not_candidate');
 const supplied=input.components;
 if(!supplied||typeof supplied!=='object'||Array.isArray(supplied)||
  Object.keys(supplied).some(k=>!COST_KEYS.includes(k)))throw Error('invalid_cost_components');
 const components=Object.fromEntries(COST_KEYS.map(k=>[k,amountRange(supplied[k],MAX_MINOR)]));
 const missing=COST_KEYS.filter(k=>components[k]===null);
 const subtotal=Object.values(components).filter(Boolean).reduce((a,v)=>({low:a.low+v.low,high:a.high+v.high}),{low:0,high:0});
 // Subtotal is not a total; an empty estimate does not imply zero cost.
 const fresh=expiry>=now&&now-observed<=30*86400000;
 return {candidate_url:candidateUrl,source_url:source,observed_at:new Date(observed).toISOString(),
  valid_until:new Date(expiry).toISOString(),currency:input.currency,basis:input.basis,scope,
  components,missing_components:missing,known_subtotal_minor:missing.length===COST_KEYS.length?null:subtotal,
  installed_total_minor:missing.length?null:subtotal,downtime_hours:amountRange(input.downtime_hours,87600),
  fresh,independently_verified:false,quote_authorized:false};
}
export function buildRecoveryReportDraft(recovery,{now,estimates=[],replacement=null,comparisonScope=null}={}){
 const clock=+new Date(now);
 if(now===null||now===undefined||!Number.isFinite(clock)||!Array.isArray(estimates)||estimates.length>6)
  throw Error('report_time_and_bounded_estimates_required');
 const matrix=buildRecoveryReviewMatrix(recovery),options=new Map();
 for(const entry of estimates){
  if(!entry||Object.keys(entry).some(k=>!['track','candidate_url','estimate'].includes(k))||options.has(entry.track))
   throw Error('duplicate_or_invalid_estimate_track');
  const track=reviewTrack(recovery,entry.track),url=searchSource(entry.candidate_url);
  if(!track.candidates.some(x=>x.url===url))throw Error('estimate_requires_recorded_candidate');
  // A newly added lead clears the prior review. Estimates cannot outrun it.
  if(track.research_review?.disposition!=='leads_for_review')
   throw Error('current_lead_review_required');
  options.set(entry.track,costEstimate(entry.estimate,{now:clock,candidateUrl:url}));
 }
 const baseline=replacement===null?null:costEstimate(replacement,{now:clock});
 const scope=comparisonScope===null?null:text(comparisonScope,500);
 if(scope!==null&&scope.length<12)throw Error('comparison_scope_required');
 const tracks=matrix.tracks.map(row=>{
  const track=reviewTrack(recovery,row.type),review=track.research_review,estimate=options.get(row.type)||null;
  let economics={status:'not_comparable',reason:'missing_estimate_or_replacement_baseline',conditional_difference_minor:null};
  if(estimate&&baseline){
   const a=estimate,b=baseline;
   const reason=!a.fresh||!b.fresh?'stale_estimate':
    a.currency!==b.currency?'currency_mismatch':
    !a.installed_total_minor||!b.installed_total_minor?'incomplete_installed_cost':
    !scope||a.scope!==scope||b.scope!==scope?'scope_not_matched':null;
   if(reason)economics={...economics,reason};
   else economics={status:'conditional_reported_cost_comparison',reason:null,
    currency:a.currency,conditional_difference_minor:{
     low:b.installed_total_minor.low-a.installed_total_minor.high,
     high:b.installed_total_minor.high-a.installed_total_minor.low},
    downtime_difference_hours:a.downtime_hours&&b.downtime_hours?{
     low:b.downtime_hours.low-a.downtime_hours.high,high:b.downtime_hours.high-a.downtime_hours.low}:null,
    savings_verified:false,technical_feasibility_verified:false};
  }
  return {...row,research_scope:review?.scope||null,reviewed_at:review?.reviewed_at||null,
   source_references:review?.search_sources||[],
   candidate_references:track.candidates.map(c=>({url:searchSource(c.url),reported_claim:text(c.claim,800)})),
   evidence_notes:review?.checks?.map(x=>({key:x.key,state:x.state,candidate_url:x.candidate_url,note:x.note}))||[],
   next_action:review?.next_action||'Complete scoped research and establish candidate evidence.',
   estimate,economics};
 });
 return {schema:'evercraft.findmypart.private-recovery-report-draft.v1',generated_at:new Date(clock).toISOString(),
  status:'PRIVATE_REVIEW_REQUIRED',tracks,replacement_baseline:baseline,comparison_scope:scope,
  all_tracks_have_reported_dispositions:matrix.all_tracks_have_reported_dispositions,
  safety_review_required:matrix.safety_review_required,selected_solution:null,
  independent_verification:false,customer_delivery_authorized:false,ordering_authorized:false,
  fabrication_authorized:false,fulfillment_authorized:false,
  limitations:['Reported source references are not independently verified.','Costs and downtime are estimates, not binding quotes or guaranteed savings.',
   'Compatibility, condition, availability, safety and manufacturability require independent confirmation.',
   'Review all free text and URLs for private data before any separately authorized customer delivery.']};
}
