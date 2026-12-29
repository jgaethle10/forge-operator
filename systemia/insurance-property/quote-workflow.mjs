// Provider-neutral evidence dossier and locally reviewed quote-profile projection.
const SPECS=[["parcel","Parcel candidate","identity","ASSESSOR_N"],["street","Recorded street address","identity","SITUS_ADDR"],["city","Recorded city","identity","SITUS_CITY"],["zip","Recorded ZIP","identity","SITUS_ZIP"],["jurisdiction","Recorded jurisdiction","identity","JURISDICT"],["water_source","Recorded water source (raw)","identity","WATER_SRC"],["sewer_source","Recorded sewer source (raw)","identity","SEWER_SRC"],["tax_fire_district","Assessor fire district (raw)","identity","FIRE_DIST"],["use_code","Assessor use code","property","USE_CODE"],["tax_year","Assessor tax year","property","TAX_YEAR"],["lot_size","Recorded parcel size (see unit)","property","SIZE"],["lot_unit","Recorded parcel size unit","property","MEASURE"],["year_built","Recorded construction year","characteristics","YEAR_BLT"],["effective_year","Effective year","characteristics","EFF_YEAR"],["quality","Recorded construction quality (raw)","characteristics","QUALITY"],["stories","Recorded stories (raw)","characteristics","STORIES"],["main_sqft","Main floor square feet","characteristics","MAIN_SQFT"],["upper_sqft","Upper floor square feet","characteristics","UPPR_SQFT"],["basement_sqft","Basement square feet","characteristics","BSMT_SQFT"],["finished_basement_sqft","Finished basement square feet","characteristics","FN_BSMT_SQ"],["bedrooms","Recorded bedrooms","characteristics","BEDROOMS"],["full_baths","Recorded full baths","characteristics","FULL_BATH"],["half_baths","Recorded half baths","characteristics","HALF_BATH"],["attached_garage","Attached garage (raw)","characteristics","ATT_GAR"],["built_in_garage","Built-in garage (raw)","characteristics","BLT_GAR"],["building_style","Building style","characteristics","BLD_STYLE"],["condition","Recorded condition (raw)","characteristics","CONDITION"],["transfer_dates","Recorded transfers (not confirmed purchase date)","sales","DOCUMENT_D"],["transfer_portion","Recorded transfer portion (raw)","sales","PORTION_IN"],["transfer_quality","Recorded transfer quality (raw)","sales","QUALITY"],["transfer_description","Recorded transfer description","sales","QUALITY_DE"]],EXTRAS=[["parcel_residential_class","Parcel residential use (not unit type)"],["dwelling_type","Individual dwelling type (independent confirmation required)"],["building_point","Building location candidate"],["fire_district","Mapped fire district"],["station_candidates","Listed station candidates (not responding assignment)"],["listed_station_routes","Road mileage for listed station candidates"],["nearest_listed_road_miles","Nearest listed station route miles (not responding assignment)"],["hydrant_mapped_feet","Nearest mapped hydrant, straight-line feet"],["flood_zone","FEMA mapped flood zone"],["flood_panel","FEMA panel and effective date"],["wildfire_neighborhood","DNR neighborhood wildfire context (not property risk)"],["purchase_date","Insured purchase date"],["above_grade_sqft","Total above-grade living area"],["gross_sqft","Gross building area"],["roof_year","Roof replacement year"],["roof_material","Roof material"],["construction_type","Construction type"],["foundation","Foundation type"],["electrical_update","Electrical update year"],["plumbing_update","Plumbing update year"],["heating_update","Heating update year"],["permit_history","Building permit history"],["county_zoning","County zoning code at candidate building point"],["zoning_jurisdiction","County zoning record jurisdiction"],["zoning_status","County zoning record status"],["historic_zoning","Historic zoning code (raw)"],["planning_applications","Recorded planning application candidates"],["responding_department","Responding fire department"],["responding_station","Responding station and road mileage"],["station_road_miles","Verified responding station road miles"],["hydrant_rating_distance","Insurer-qualified hydrant distance"],["protection_class","Protection class"]];
const EXTRA_LABELS=Object.fromEntries(EXTRAS),FIELD_IDS=[...SPECS.map(x=>x[0]),...EXTRAS.map(x=>x[0])];
const GENERAL_PROFILE={
  "schema": "evercraft.quote-profile.v1",
  "name": "General homeowners worksheet (not a carrier template)",
  "version": "1",
  "product": "Homeowners",
  "pages": [
    {
      "title": "Property",
      "questions": [
        {
          "id": "p1",
          "prompt": "Property address",
          "field": "street"
        },
        {
          "id": "p2",
          "prompt": "City",
          "field": "city"
        },
        {
          "id": "p3",
          "prompt": "Year built",
          "field": "year_built"
        },
        {
          "id": "p4",
          "prompt": "Purchase date",
          "field": "purchase_date"
        },
        {
          "id": "p5",
          "prompt": "Above-grade living area",
          "field": "above_grade_sqft"
        }
      ]
    },
    {
      "title": "Construction",
      "questions": [
        {
          "id": "c1",
          "prompt": "Main floor square feet",
          "field": "main_sqft"
        },
        {
          "id": "c2",
          "prompt": "Finished basement square feet",
          "field": "finished_basement_sqft"
        },
        {
          "id": "c3",
          "prompt": "Construction type",
          "field": "construction_type"
        },
        {
          "id": "c4",
          "prompt": "Roof year",
          "field": "roof_year"
        },
        {
          "id": "c5",
          "prompt": "Roof material",
          "field": "roof_material"
        }
      ]
    },
    {
      "title": "Protection",
      "questions": [
        {
          "id": "f1",
          "prompt": "Fire district",
          "field": "fire_district"
        },
        {
          "id": "f2",
          "prompt": "Responding fire station road miles",
          "field": "station_road_miles"
        },
        {
          "id": "f3",
          "prompt": "Insurer-qualified hydrant distance",
          "field": "hydrant_rating_distance"
        },
        {
          "id": "f4",
          "prompt": "Protection class",
          "field": "protection_class"
        },
        {
          "id": "f5",
          "prompt": "Mapped flood zone",
          "field": "flood_zone"
        }
      ]
    },
    {
      "title": "Customer questions",
      "questions": [
        {
          "id": "m1",
          "prompt": "Occupancy and intended use",
          "field": null
        },
        {
          "id": "m2",
          "prompt": "Current coverage and requested limits",
          "field": null
        },
        {
          "id": "m3",
          "prompt": "Prior losses and other underwriting questions",
          "field": null
        }
      ]
    }
  ]
};
function usable(v){return typeof v==="number"&&Number.isFinite(v)||typeof v==="string"&&v.trim().length>0&&v.length<=500;}

// WAC 458-53-030(5): exact statewide two-digit codes only. County-specific
// extended codes need a verified crosswalk; never infer from a unit suffix.
const WA_LAND_USE_SOURCE="https://app.leg.wa.gov/WAC/default.aspx?cite=458-53-030";
const WA_RESIDENTIAL_CLASSES=Object.freeze({
 "11":"single-family residential",
 "12":"multi-family residential (2–4 units)",
 "13":"multi-family residential (5 or more units)",
 "14":"residential condominium",
 "15":"mobile home park or court",
 "16":"hotel or motel",
 "17":"institutional lodging",
 "18":"other residential",
 "19":"vacation or cabin"
});
function makeDossier(r){
 if(r?.schema!=="evercraft.insurance.yakima-research.v1"||!Number.isFinite(Date.parse(r.retrieved_at)))throw Error("invalid_research_response");
 const stamp=r.retrieved_at,identity=r.identity,matched=identity?.status==="parcel_candidate"&&typeof identity.parcel?.ASSESSOR_N==="string"&&/^\d{11}$/.test(identity.parcel.ASSESSOR_N);
 const fields={};
 function add(id,label,values,status,source,notes=""){
  const evidence=Array.isArray(values)?values.filter(usable).map(v=>typeof v==="string"?v.trim():v):[];
  const distinct=[...new Set(evidence)];
  const provenance=typeof source==="string"&&source.trim()?source:null;
  const eligible=matched&&["parcel_candidate","single_record_candidate","district_candidate","footprint_point_candidate","agent_asserted_point","mapped_candidate","mapped_single_zone","neighborhood_context","zoning_context_candidate","complete_listed_route_candidate"].includes(status)&&distinct.length===1&&provenance;
  fields[id]={id,label,value:eligible?distinct[0]:null,candidates:matched?distinct:[],status:!matched?"identity_unresolved":distinct.length>1?"multiple_values_review":!provenance&&distinct.length?"source_missing":eligible?"evidence_candidate":distinct.length===0&&["parcel_candidate","single_record_candidate","recorded_transfer_candidates","mapped_candidate","mapped_single_zone","district_candidate"].includes(status)?"missing_value":typeof status==="string"?status:"not_researched",source_ref:provenance,retrieved_at:stamp,notes,review_required:true};
 }
 for(const [id,label,group,key] of SPECS){
  const record=group==="identity"?identity:r.assessor?.[group];
  const rows=group==="identity"?[identity?.parcel]:Array.isArray(record?.records)?record.records:[];
  const vals=rows.filter(Boolean).map(x=>x[key]).map(v=>id==="transfer_dates"&&typeof v==="number"?new Date(v).toJSON():v);
  add(id,label,vals,record?.status,record?.source_ref,group==="sales"?"Recorded transfer evidence, not proof of insured purchase.":group==="characteristics"?"Assessor record; confirm building and current condition.":"");
 }
 // Land use describes the parcel, not a specific apartment, tenure, or carrier
 // dwelling category. Keep the interpretation out of automatic quote projection.
 const rawUse=fields.use_code;
 const code=rawUse?.status==="evidence_candidate"&&(typeof rawUse.value==="string"||Number.isInteger(rawUse.value))?String(rawUse.value):"";
 const useClass=/^\d{2}$/.test(code)&&Object.hasOwn(WA_RESIDENTIAL_CLASSES,code)?WA_RESIDENTIAL_CLASSES[code]:null;
 add("parcel_residential_class",EXTRA_LABELS.parcel_residential_class,useClass?[useClass]:[],useClass?"parcel_land_use_context":"independent_confirmation_required",rawUse?.source_ref??null,"Parcel-level interpretation of exact assessor use code under "+WA_LAND_USE_SOURCE+"; does not establish an individual dwelling type, unit count, or occupancy.");
 add("dwelling_type",EXTRA_LABELS.dwelling_type,[],"independent_confirmation_required",null,"Require unit-specific evidence and agent review. Do not derive an apartment, condominium or manufactured dwelling from the parcel class or unit suffix alone.");
 const bp=r.building_point,d=r.fire_district,h=r.hydrants,f=r.flood,w=r.wildfire;
 const p=bp?.point;
 add("building_point",EXTRA_LABELS.building_point,p&&Number.isFinite(p.latitude)&&Number.isFinite(p.longitude)?[p.latitude+", "+p.longitude]:[],bp?.status,p?.source_ref??bp?.source_ref,"Candidate, not independently verified rooftop.");
 add("fire_district",EXTRA_LABELS.fire_district,[d?.district?.name],d?.status,d?.source_ref,"Not proof of dispatch assignment.");
 const stations=Array.isArray(r.station_candidates)?r.station_candidates:[];
 add("station_candidates",EXTRA_LABELS.station_candidates,stations.map(x=>[x?.name,x?.address,x?.source_ref].filter(usable).join(" | ")),"directory_candidates",null,"Directory candidates only; see individual source references.");
 const routeReview=r.station_routes,routeRows=Array.isArray(routeReview?.routes)?routeReview.routes:[],nearest=routeReview?.nearest_listed_route_candidate;
 add("listed_station_routes",EXTRA_LABELS.listed_station_routes,routeRows.map(x=>[x.station_id,Number.isFinite(x.distance_miles)?x.distance_miles.toFixed(3)+" miles":null,x.source_ref].filter(usable).join(" | ")),routeReview?.comparison_complete_for_listed_candidates?"listed_route_comparison":"partial_listed_routes",routeReview?.route_provider,"Partial official station directory; not a dispatch or carrier rating determination.");
 add("nearest_listed_road_miles",EXTRA_LABELS.nearest_listed_road_miles,[routeReview?.comparison_complete_for_listed_candidates?nearest?.distance_miles:null],routeReview?.comparison_complete_for_listed_candidates?"complete_listed_route_candidate":"incomplete_listed_routes",nearest?.source_ref,"Nearest within listed candidates only. Responding station and insurer mileage remain unverified.");
 add("hydrant_mapped_feet",EXTRA_LABELS.hydrant_mapped_feet,[h?.nearest_mapped_distance_feet],h?.status,h?.source_ref,"Straight-line proximity, not hose lay or insurer distance.");
 const fc=f?.flood_lookup?.context,zone=f?.fields?.flood_zone;
 add("flood_zone",EXTRA_LABELS.flood_zone,[zone?.value],zone?.status==="documented"?f?.flood_lookup?.status:"needs_review",fc?.source_ref,"Confirm building point and effective panel; no coverage conclusion.");
 add("flood_panel",EXTRA_LABELS.flood_panel,(Array.isArray(fc?.firm_panels)?fc.firm_panels:[]).map(x=>[x.firm_panel,x.effective_date].filter(usable).join(" | ")),f?.flood_lookup?.status,fc?.source_ref,"Panel evidence, not a coverage determination.");
 add("wildfire_neighborhood",EXTRA_LABELS.wildfire_neighborhood,[w?.neighborhood?.hazard_rating],w?.status,w?.source_ref,"Neighborhood aggregate only.");
 const zoning=r.planning?.zoning, permits=r.planning?.permits;
 const zones=Array.isArray(zoning?.records)?zoning.records:[];
 for(const [id,key] of [["county_zoning","zone"],["zoning_jurisdiction","jurisdiction"],["zoning_status","record_status"],["historic_zoning","historic_zone"]])add(id,EXTRA_LABELS[id],zones.map(x=>x[key]),zoning?.status,zoning?.source_ref,"County point intersection only; verify municipal jurisdiction and current legal zoning.");
 const applications=Array.isArray(permits?.records)?permits.records:[];
 add("planning_applications",EXTRA_LABELS.planning_applications,applications.map(x=>[x.case_number,x.type,x.submitted_at,x.decision_at,x.decision_type,x.recorded_year,x.active].filter(usable).join(" | ")),permits?.status,permits?.source_ref,"Exact parcel planning records only, not complete building permit history or proof of completed improvements.");
 if(matched&&permits?.status==="planning_application_candidates"&&fields.planning_applications.candidates.length)fields.planning_applications.status="planning_application_candidates";
 for(const [id,label] of EXTRAS)if(!Object.hasOwn(fields,id))add(id,label,[],["purchase_date","roof_year","roof_material","construction_type","foundation","electrical_update","plumbing_update","heating_update"].includes(id)?"independent_confirmation_required":id==="protection_class"?"licensed_rating_report_required":"not_collected",null);
 return {schema:"evercraft.property-dossier.v1",scope:"Yakima County regional prototype",retrieved_at:stamp,identity_status:identity?.status==="parcel_candidate"&&!matched?"identity_mismatch":identity?.status??"missing",fields,blockers:Array.isArray(r.blockers)?r.blockers.filter(x=>typeof x==="string"):[],human_review_required:true,quote_submission_authorized:false,coverage_or_eligibility_decision:null};
}

function validateProfile(p){
 const str=(v,n)=>typeof v==="string"&&v.trim().length>0&&v.length<=n;
 if(p?.schema!=="evercraft.quote-profile.v1"||!str(p.name,100)||!str(p.version,60)||!str(p.product,100)||!Array.isArray(p.pages)||p.pages.length<1||p.pages.length>30)throw Error("invalid_profile");
 const seen=new Set(),pages=[];let count=0;
 for(const page of p.pages){
  if(!str(page?.title,120)||!Array.isArray(page.questions)||!page.questions.length)throw Error("invalid_page");
  const questions=[];
  for(const q of page.questions){
   if(++count>300||!str(q?.id,80)||seen.has(q.id)||!str(q.prompt,300)||!(q.field===null||FIELD_IDS.includes(q.field)))throw Error("invalid_question");
   seen.add(q.id);
   questions.push({id:q.id,prompt:q.prompt,field:q.field});
  }
  pages.push({title:page.title,questions});
 }
 return {schema:p.schema,name:p.name,version:p.version,product:p.product,pages,verification:"local_unverified_template"};
}

function projectQuote(dossier,profile){
 const p=validateProfile(profile);
 if(dossier?.schema!=="evercraft.property-dossier.v1")throw Error("invalid_dossier");
 const pages=p.pages.map(page=>({title:page.title,questions:page.questions.map(q=>{
  const e=q.field&&Object.hasOwn(dossier.fields,q.field)?dossier.fields[q.field]:null;
  const matched=dossier.identity_status==="parcel_candidate";
  const candidate=matched&&e?.status==="evidence_candidate"&&usable(e.value)&&typeof e.source_ref==="string"&&e.source_ref.trim().length>0&&Number.isFinite(Date.parse(e.retrieved_at));
  return {id:q.id,prompt:q.prompt,field:q.field,value:candidate?e.value:null,candidates:matched&&Array.isArray(e?.candidates)?e.candidates.filter(usable):[],status:!q.field?"agent_or_customer_input_required":!matched?"identity_unresolved":candidate?"review_source_candidate":e?.status==="evidence_candidate"?"candidate_evidence_incomplete":e?.status??"not_collected",source_ref:matched?e?.source_ref??null:null,retrieved_at:matched?e?.retrieved_at??null:null,notes:matched?e?.notes??"":"",review_required:true};
 })}));
 return {profile:p.name,version:p.version,verification:p.verification,pages,quote_submission_authorized:false};
}
// Counts describe research availability, never agent verification or quote completion.
function summarizeQuoteReview(dossier,profile){
 const workflow=projectQuote(dossier,profile);
 const identityMatched=dossier.identity_status==="parcel_candidate";
 const totals={questions:0,source_candidates:0,manual_input:0,unresolved_evidence:0};
 const followups=[];
 const pages=workflow.pages.map((page,index)=>{
  const counts={questions:0,source_candidates:0,manual_input:0,unresolved_evidence:0};
  for(const q of page.questions){
   const candidate=identityMatched&&q.status==="review_source_candidate"&&usable(q.value)&&
    typeof q.source_ref==="string"&&q.source_ref.trim().length>0&&Number.isFinite(Date.parse(q.retrieved_at));
   const group=q.field===null?"manual_input":candidate?"source_candidates":"unresolved_evidence";
   counts.questions++;counts[group]++;
   if(group!=="source_candidates")followups.push({page_index:index,question_id:q.id,prompt:q.prompt,field:q.field,reason:group==="manual_input"?"agent_or_customer_input_required":!identityMatched?"identity_unresolved":q.status==="review_source_candidate"?"candidate_evidence_incomplete":q.status});
  }
  for(const key of Object.keys(totals))totals[key]+=counts[key];
  return {page_index:index,title:page.title,...counts};
 });
 return {schema:"evercraft.quote-review-summary.v1",...totals,pages,followups,identity_candidate_present:identityMatched,
  template_verified:false,human_review_required:true,quote_submission_authorized:false};
}
export {makeDossier,validateProfile,projectQuote,summarizeQuoteReview,GENERAL_PROFILE,FIELD_IDS};
