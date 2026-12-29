// Review-only benchmark; does not collect property records, authenticate baselines, or authorize release.
function evaluatePropertyTrial({fixtureId,revision,dossier,baseline,timing}={}){
 const ids=["toppenish-city-hall","wapato-city-hall","union-gap-city-hall","yakima-city-hall","synthetic-control"];
 const fields=["parcel","street","city","year_built","main_sqft","fire_district","flood_zone","hydrant_mapped_feet","purchase_date","station_road_miles","hydrant_rating_distance","protection_class"];
 const str=v=>typeof v==="string"&&v.trim().length>0&&v.length<=500;
 const scalar=v=>typeof v==="number"&&Number.isFinite(v)||str(v);
 const stamp=v=>str(v)&&Number.isFinite(Date.parse(v));
 if(!ids.includes(fixtureId)||typeof revision!=="string"||!/^[0-9a-f]{40}$/.test(revision))throw Error("fixed_fixture_and_revision_required");
 if(dossier?.schema!=="evercraft.property-dossier.v1"||!stamp(dossier.retrieved_at)||dossier.human_review_required!==true||dossier.quote_submission_authorized!==false||!dossier.fields||typeof dossier.fields!=="object")throw Error("invalid_review_dossier");
 if(!baseline||typeof baseline!=="object"||Array.isArray(baseline)||Object.keys(baseline).some(k=>!fields.includes(k)))throw Error("invalid_baseline_scope");
 const outcomes={};
 for(const key of fields){
  const b=Object.hasOwn(baseline,key)?baseline[key]:null;
  const d=Object.hasOwn(dossier.fields,key)?dossier.fields[key]:null;
  if(!d||typeof d.status!=="string"||!d.status.trim()||d.review_required!==true||!Object.hasOwn(d,"value")){outcomes[key]="unsupported_candidate";continue;}
  const candidate=d.status==="evidence_candidate";
  const admissible=candidate&&scalar(d.value)&&str(d.source_ref)&&stamp(d.retrieved_at)&&d.review_required===true&&dossier.identity_status==="parcel_candidate";
  if(candidate&&!admissible||!candidate&&d?.value!=null){outcomes[key]="unsupported_candidate";continue;}
  if(!b||b.status==="unknown"){outcomes[key]="baseline_missing";continue;}
  if(!["observed_value","expected_withheld"].includes(b.status)||b.independent_review_declared!==true||!str(b.source_ref)||!stamp(b.observed_at)||b.status==="observed_value"&&!scalar(b.value)||b.status==="expected_withheld"&&b.value!=null){outcomes[key]="baseline_invalid";continue;}
  // A shared source cannot independently confirm either a value or an abstention.
  if(b.status==="expected_withheld"){
   outcomes[key]=admissible?"unexpected_candidate":str(d.source_ref)&&b.source_ref.trim()===d.source_ref.trim()?"baseline_not_distinct":"correctly_withheld";continue;
  }
  if(!admissible){outcomes[key]="expected_value_withheld";continue;}
  if(b.source_ref.trim()===d.source_ref.trim()){outcomes[key]="baseline_not_distinct";continue;}
  outcomes[key]=Object.is(b.value,d.value)?"exact_match":"mismatch";
 }
 const counts={exact_match:0,mismatch:0,correctly_withheld:0,unexpected_candidate:0,expected_value_withheld:0,baseline_missing:0,baseline_invalid:0,baseline_not_distinct:0,unsupported_candidate:0};
 for(const status of Object.values(outcomes))counts[status]++;
 const comparable=counts.exact_match+counts.mismatch;
 const comparisonComplete=counts.exact_match+counts.correctly_withheld===fields.length&&counts.exact_match>0;
 const validDuration=n=>typeof n==="number"&&Number.isSafeInteger(n)&&n>0&&n<=86400000;
 const timingComparable=timing?.same_scope_declared===true&&timing?.both_reviewed_complete_declared===true&&timing?.includes_source_lookup_and_review===true&&validDuration(timing.manual_ms)&&validDuration(timing.assisted_ms)&&str(timing.manual_receipt_ref)&&str(timing.assisted_receipt_ref)&&timing.manual_receipt_ref!==timing.assisted_receipt_ref;
 const delta=comparisonComplete&&timingComparable?timing.manual_ms-timing.assisted_ms:null;
 return {schema:"evercraft.insurance.property-validation-trial.v1",fixture_id:fixtureId,revision,synthetic:fixtureId==="synthetic-control",outcomes,counts,compared_fields:comparable,comparison_complete:comparisonComplete,exact_agreement_percent:comparable?100*counts.exact_match/comparable:null,timing_comparable:timingComparable,time_delta_ms:delta,independent_review_authenticated:false,live_validation_verified:false,commercial_release_authorized:false};
}
export {evaluatePropertyTrial};
