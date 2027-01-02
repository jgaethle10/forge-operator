import test from "node:test";
import assert from "node:assert/strict";
import {makeDossier,validateProfile,projectQuote,summarizeQuoteReview,GENERAL_PROFILE} from "./quote-workflow.mjs";
const fixture={"schema":"evercraft.insurance.yakima-research.v1","retrieved_at":"2026-12-22T00:00:00Z","identity":{"status":"parcel_candidate","source_ref":"synthetic:parcel","parcel":{"ASSESSOR_N":"12345678901","SITUS_ADDR":"100 Synthetic Ave","SITUS_CITY":"Toppenish","WATER_SRC":"CITY","FIRST_NAME":"never retain"}},"assessor":{"characteristics":{"status":"single_record_candidate","source_ref":"synthetic:characteristics","records":[{"YEAR_BLT":1972,"MAIN_SQFT":1200,"UPPR_SQFT":400,"BSMT_SQFT":600,"QUALITY":"Q","BEDROOMS":3}]},"sales":{"status":"recorded_transfer_candidates","source_ref":"synthetic:sales","records":[{"DOCUMENT_D":"2020-01-01"}]}},"hydrants":{"status":"mapped_candidate","nearest_mapped_distance_feet":300,"source_ref":"synthetic:hydrants"},"wildfire":{"status":"neighborhood_context","source_ref":"synthetic:dnr","neighborhood":{"hazard_rating":"HIGH"}}};
test("all known fields captured",()=>assert.equal((()=>makeDossier(fixture).fields.bedrooms.value===3&&makeDossier(fixture).fields.water_source.value==="CITY")(),true));
test("private fields excluded",()=>assert.equal((()=>!JSON.stringify(makeDossier(fixture)).includes("never retain"))(),true));
test("no area inference",()=>assert.equal((()=>makeDossier(fixture).fields.above_grade_sqft.value===null&&makeDossier(fixture).fields.main_sqft.value===1200)(),true));
test("purchase date not transfer date",()=>assert.equal((()=>makeDossier(fixture).fields.purchase_date.value===null&&makeDossier(fixture).fields.transfer_dates.candidates[0]==="2020-01-01")(),true));
test("straight line not insurer distance",()=>assert.equal((()=>makeDossier(fixture).fields.hydrant_mapped_feet.value===300&&makeDossier(fixture).fields.hydrant_rating_distance.value===null)(),true));
test("conflicting buildings preserve candidates",()=>assert.equal((()=>{const x=JSON.parse(JSON.stringify(fixture));x.assessor.characteristics.status="multiple_records_review";x.assessor.characteristics.records.push({YEAR_BLT:1980});const f=makeDossier(x).fields.year_built;return f.value===null&&f.candidates.length===2&&f.status==="multiple_values_review"})(),true));
test("identity failure suppresses evidence",()=>assert.equal((()=>{const x={...fixture,identity:{status:"ambiguous"}};return makeDossier(x).fields.year_built.candidates.length===0})(),true));
test("source missing blocks value",()=>assert.equal((()=>{const x=JSON.parse(JSON.stringify(fixture));delete x.assessor.characteristics.source_ref;return makeDossier(x).fields.year_built.value===null})(),true));
test("same evidence ordered by template",()=>assert.equal((()=>{const d=makeDossier(fixture);const p={...GENERAL_PROFILE,pages:[{title:"Second first",questions:[{id:"a",prompt:"A",field:"bedrooms"},{id:"b",prompt:"B",field:"year_built"}]}]};const r=projectQuote(d,p);return r.pages[0].questions[0].value===3&&r.pages[0].questions[1].value===1972})(),true));
test("manual question never inferred",()=>assert.equal((()=>projectQuote(makeDossier(fixture),GENERAL_PROFILE).pages[3].questions[0].status==="agent_or_customer_input_required")(),true));
test("unknown mapping rejected",()=>assert.equal((()=>{try{validateProfile({...GENERAL_PROFILE,pages:[{title:"x",questions:[{id:"a",prompt:"x",field:"owner_name"}]}]});return false}catch{return true}})(),true));
test("duplicate question rejected",()=>assert.equal((()=>{try{validateProfile({...GENERAL_PROFILE,pages:[{title:"x",questions:[{id:"a",prompt:"x",field:null},{id:"a",prompt:"y",field:null}]}]});return false}catch{return true}})(),true));
test("profile cannot self certify",()=>assert.equal((()=>validateProfile({...GENERAL_PROFILE,verification:"carrier_verified"}).verification==="local_unverified_template")(),true));
test("no quote authority",()=>assert.equal((()=>projectQuote(makeDossier(fixture),GENERAL_PROFILE).quote_submission_authorized===false)(),true));

test("planning applications do not become completed permits or roof replacements",()=>{const r=makeDossier({...fixture,planning:{permits:{status:"planning_application_candidates",source_ref:"synthetic:planning",records:[{case_number:"SYNTHETIC-1",type:"ADU",recorded_year:"2020"}]},zoning:{status:"zoning_context_candidate",source_ref:"synthetic:zoning",records:[{zone:"R-1",jurisdiction:"Synthetic",record_status:"ACTIVE"}]}}});assert.equal(r.fields.county_zoning.value,"R-1");assert.equal(r.fields.planning_applications.value,null);assert.equal(r.fields.planning_applications.status,"planning_application_candidates");assert.equal(r.fields.permit_history.value,null);assert.equal(r.fields.roof_year.value,null);});
test("multiple zoning polygons keep both candidates and no single code",()=>{const r=makeDossier({...fixture,planning:{zoning:{status:"multiple_zones_review",source_ref:"synthetic:zoning",records:[{zone:"R-1"},{zone:"AG"}]}}});assert.equal(r.fields.county_zoning.value,null);assert.deepEqual(r.fields.county_zoning.candidates,["R-1","AG"]);});

// Benchmark uses fixed synthetic data, not customer records or real timing evidence.
import {evaluatePropertyTrial} from "./property-validation.mjs";
const validationFields=["parcel","street","city","year_built","main_sqft","fire_district","flood_zone","hydrant_mapped_feet","purchase_date","station_road_miles","hydrant_rating_distance","protection_class"];
const validationDossier=makeDossier(fixture);
const validationBaseline=Object.fromEntries(validationFields.map(k=>[k,{status:validationDossier.fields[k].value===null?"expected_withheld":"observed_value",value:validationDossier.fields[k].value,source_ref:"synthetic:independent-review",observed_at:"2026-12-22T00:00:00Z",independent_review_declared:true}]));
const validationTiming={"same_scope_declared":true,"both_reviewed_complete_declared":true,"includes_source_lookup_and_review":true,"manual_ms":3000,"assisted_ms":1000,"manual_receipt_ref":"synthetic:manual","assisted_receipt_ref":"synthetic:assisted"};
const trial=(overrides={})=>evaluatePropertyTrial({fixtureId:"synthetic-control",revision:"a".repeat(40),dossier:validationDossier,baseline:validationBaseline,timing:validationTiming,...overrides});
test("review benchmark measures exact comparison and declared paired timings without live claim",()=>{const r=trial();assert.equal(r.comparison_complete,true);assert.equal(r.counts.exact_match+r.counts.correctly_withheld,12);assert.equal(r.exact_agreement_percent,100);assert.equal(r.time_delta_ms,2000);assert.equal(r.live_validation_verified,false);assert.equal(r.commercial_release_authorized,false);});
test("benchmark missing baseline does not inflate completion",()=>{const r=trial({baseline:{}});assert.equal(r.counts.baseline_missing,12);assert.equal(r.comparison_complete,false);assert.equal(r.time_delta_ms,null);});
test("benchmark mismatched parcel holds timing claim",()=>{const r=trial({baseline:{...validationBaseline,parcel:{...validationBaseline.parcel,value:"99999999999"}}});assert.equal(r.counts.mismatch,1);assert.equal(r.comparison_complete,false);assert.equal(r.time_delta_ms,null);});
test("benchmark same-source baseline not counted as independent",()=>assert.equal(trial({baseline:{...validationBaseline,parcel:{...validationBaseline.parcel,source_ref:validationDossier.fields.parcel.source_ref}}}).counts.baseline_not_distinct,1));
test("benchmark unexpected candidate is not a successful abstention",()=>assert.equal(trial({baseline:{...validationBaseline,parcel:{...validationBaseline.parcel,status:"expected_withheld",value:null}}}).counts.unexpected_candidate,1));
test("benchmark unsupported candidate is rejected even with missing baseline",()=>assert.equal(trial({baseline:{},dossier:{...validationDossier,fields:{...validationDossier.fields,parcel:{...validationDossier.fields.parcel,source_ref:null}}}}).counts.unsupported_candidate,1));
test("benchmark incomplete or same-receipt timing is withheld",()=>{assert.equal(trial({timing:{...validationTiming,both_reviewed_complete_declared:false}}).time_delta_ms,null);assert.equal(trial({timing:{...validationTiming,assisted_receipt_ref:validationTiming.manual_receipt_ref}}).time_delta_ms,null);});
test("benchmark unknown fixture and bad revision rejected",()=>{assert.throws(()=>trial({fixtureId:"customer"}));assert.throws(()=>trial({revision:"main"}));});
test("benchmark missing expected value is not a correct abstention",()=>assert.equal(trial({dossier:{...validationDossier,fields:{...validationDossier.fields,parcel:{status:"not_collected",value:null,review_required:true}}}}).counts.expected_value_withheld,1));
test("benchmark missing independence declaration is invalid",()=>assert.equal(trial({baseline:{...validationBaseline,parcel:{...validationBaseline.parcel,independent_review_declared:false}}}).counts.baseline_invalid,1));
test("benchmark slower assisted trial preserves negative time delta",()=>assert.equal(trial({timing:{...validationTiming,manual_ms:1000,assisted_ms:3000}}).time_delta_ms,-2000));
test("benchmark results do not publish values or baseline references",()=>{const s=JSON.stringify(trial());assert.equal(s.includes("12345678901"),false);assert.equal(s.includes("synthetic:independent-review"),false);});

test("benchmark absent dossier field cannot count as a correct abstention",()=>{const fields={...validationDossier.fields};delete fields.purchase_date;const r=trial({dossier:{...validationDossier,fields}});assert.equal(r.counts.unsupported_candidate,1);assert.equal(r.comparison_complete,false);assert.equal(r.time_delta_ms,null);});

import {parsePublicValidationArgs,capturePublicFixture} from "./public-fixture-capture.mjs";
const captureRevision="b".repeat(40);
const publicFixtureResearch=async({address})=>({...fixture,identity:{...fixture.identity,parcel:{...fixture.identity.parcel,SITUS_ADDR:address.street,SITUS_CITY:address.city}}});
test("public capture CLI accepts only fixed explicitly selected fixture",()=>{assert.equal(parsePublicValidationArgs(["--live-public-fixture","toppenish-city-hall"]),"toppenish-city-hall");for(const args of [[],["--live-public-fixture","customer"],["--live-public-fixture","constructor"],["--live-public-fixture","toppenish-city-hall","extra"]])assert.throws(()=>parsePublicValidationArgs(args));});
test("public capture passes fixed address and keeps independent baseline absent",async()=>{let n=0,seen;const r=await capturePublicFixture({fixtureId:"toppenish-city-hall",revision:captureRevision,clock:()=>n++?100:0,research:async x=>{seen=x;return publicFixtureResearch(x);}});assert.deepEqual(seen,{address:{street:"21 W 1st Ave",city:"Toppenish"}});assert.equal(r.fixture_identity_matches,true);assert.equal(r.lookup_and_projection_ms,100);assert.equal(r.comparison.counts.baseline_missing,12);assert.equal(r.comparison.time_delta_ms,null);assert.equal(r.live_validation_verified,false);assert.equal(r.commercial_release_authorized,false);assert.equal(JSON.stringify(r).includes("never retain"),false);});
test("public capture wrong fixture identity suppresses property values",async()=>{const r=await capturePublicFixture({fixtureId:"wapato-city-hall",revision:captureRevision,research:async()=>fixture});assert.equal(r.fixture_identity_matches,false);assert.equal(r.source_identity_status,"parcel_candidate");assert.equal(r.dossier.fields.parcel.value,null);assert.equal(r.dossier.fields.year_built.value,null);});
test("public capture rejects arbitrary fixture before lookup",async()=>{let calls=0;await assert.rejects(()=>capturePublicFixture({fixtureId:"customer",revision:captureRevision,research:async()=>{calls++;return fixture;}}));assert.equal(calls,0);});
test("public capture preserves unresolved source without inventing values",async()=>{const r=await capturePublicFixture({fixtureId:"yakima-city-hall",revision:captureRevision,research:async()=>({...fixture,identity:{status:"invalid_or_incomplete"}})});assert.equal(r.fixture_identity_matches,false);assert.equal(r.source_identity_status,"invalid_or_incomplete");assert.equal(r.dossier.fields.year_built.value,null);assert.equal(r.comparison.comparison_complete,false);});
test("public capture normalizes repeated whitespace without loosening identity",async()=>{const r=await capturePublicFixture({fixtureId:"toppenish-city-hall",revision:captureRevision,research:async()=>({...fixture,identity:{...fixture.identity,parcel:{...fixture.identity.parcel,SITUS_ADDR:"21  W\t1st Ave",SITUS_CITY:" toppenish "}}})});assert.equal(r.fixture_identity_matches,true);assert.equal(r.comparison.counts.baseline_missing,12);});

import {makePublicBaselineTemplate,reviewPublicFixtureCapture} from "./public-fixture-review.mjs";
const publicReviewCapture=()=>capturePublicFixture({fixtureId:"toppenish-city-hall",revision:captureRevision,research:publicFixtureResearch});
function reviewBaseline(capture){
 const b=makePublicBaselineTemplate(capture.fixture_id,capture.revision);
 for(const k of validationFields){
  const row=capture.dossier.fields[k];
  b.fields[k]={status:row.value===null?"expected_withheld":"observed_value",value:row.value,source_ref:"synthetic:manual-review",observed_at:"2026-12-22T00:00:00Z",independent_review_declared:true};
 }
 return b;
}
test("offline public baseline template contains no observed values",()=>{const b=makePublicBaselineTemplate("toppenish-city-hall",captureRevision);assert.equal(Object.keys(b.fields).length,12);assert.ok(Object.values(b.fields).every(x=>x.status==="unknown"&&x.value===null&&!x.independent_review_declared));assert.throws(()=>makePublicBaselineTemplate("customer",captureRevision));});
test("offline public review binds independent identity and returns only comparison outcomes",async()=>{const c=await publicReviewCapture();const r=reviewPublicFixtureCapture(c,reviewBaseline(c));assert.equal(r.identity_binding_checked,true);assert.equal(r.comparison.comparison_complete,true);assert.equal(r.comparison.exact_agreement_percent,100);assert.equal(r.comparison.time_delta_ms,null);assert.equal(r.capture_authenticity_verified,false);assert.equal(r.commercial_release_authorized,false);assert.equal(JSON.stringify(r).includes(c.dossier.fields.parcel.value),false);});
test("offline review rejects a different fixture or revision",async()=>{const c=await publicReviewCapture();const b=reviewBaseline(c);assert.throws(()=>reviewPublicFixtureCapture(c,{...b,revision:"c".repeat(40)}),/review_binding_mismatch/);assert.throws(()=>reviewPublicFixtureCapture(c,{...b,fixture_id:"wapato-city-hall"}),/review_binding_mismatch/);});
test("offline review refuses unverified or mismatched independent parcel",async()=>{const c=await publicReviewCapture();const b=reviewBaseline(c);assert.throws(()=>reviewPublicFixtureCapture(c,makePublicBaselineTemplate(c.fixture_id,c.revision)),/independent_identity_required/);assert.throws(()=>reviewPublicFixtureCapture(c,{...b,fields:{...b.fields,parcel:{...b.fields.parcel,value:"99999999999"}}}),/independent_identity_mismatch/);assert.throws(()=>reviewPublicFixtureCapture(c,{...b,fields:{...b.fields,parcel:{...b.fields.parcel,source_ref:c.dossier.fields.parcel.source_ref}}}),/independent_identity_required/);});
test("offline review refuses unresolved capture and missing scope",async()=>{const c=await publicReviewCapture();const b=reviewBaseline(c);assert.throws(()=>reviewPublicFixtureCapture({...c,fixture_identity_matches:false},b),/capture_identity_unresolved/);const fields={...c.dossier.fields};delete fields.purchase_date;assert.throws(()=>reviewPublicFixtureCapture({...c,dossier:{...c.dossier,fields}},b),/capture_scope_mismatch/);});
test("offline review with partial nonidentity baseline cannot claim completion",async()=>{const c=await publicReviewCapture();const b=reviewBaseline(c);b.fields.year_built={status:"unknown"};const r=reviewPublicFixtureCapture(c,b);assert.equal(r.comparison.comparison_complete,false);assert.equal(r.comparison.counts.baseline_missing,1);assert.equal(r.comparison.time_delta_ms,null);});


test("review summary separates source candidates, unresolved evidence and manual questions",()=>{
 const r=summarizeQuoteReview(makeDossier(fixture),GENERAL_PROFILE);
 assert.equal(r.questions,18);assert.equal(r.source_candidates,4);assert.equal(r.unresolved_evidence,11);assert.equal(r.manual_input,3);
 assert.equal(r.followups.length,14);assert.equal(r.pages[0].questions,5);
 assert.equal(r.template_verified,false);assert.equal(r.human_review_required,true);assert.equal(r.quote_submission_authorized,false);
 assert.ok(r.followups.some(x=>x.field==="purchase_date"&&x.page_index===0));
 assert.ok(r.followups.some(x=>x.field==="hydrant_rating_distance"&&x.page_index===2));
});
test("review summary cannot promote unresolved identity or a forged candidate without provenance",()=>{
 const d=makeDossier(fixture);d.fields.year_built.source_ref=null;
 assert.equal(projectQuote(d,GENERAL_PROFILE).pages[0].questions[2].value,null);
 assert.equal(summarizeQuoteReview(d,GENERAL_PROFILE).source_candidates,3);
 d.identity_status="ambiguous";
 const r=summarizeQuoteReview(d,GENERAL_PROFILE);
 assert.equal(r.source_candidates,0);assert.equal(r.unresolved_evidence,15);
 assert.ok(projectQuote(d,GENERAL_PROFILE).pages.flatMap(p=>p.questions).every(q=>q.value===null&&q.candidates.length===0));
});
test("review summary never embeds researched values or source references",()=>{
 const r=JSON.stringify(summarizeQuoteReview(makeDossier(fixture),GENERAL_PROFILE));
 assert.ok(!r.includes("100 Synthetic Ave"));assert.ok(!r.includes("synthetic:characteristics"));
});

function useFixture(codes,{status="single_record_candidate",source_ref="synthetic:land-use"}={}){
 const r=structuredClone(fixture);
 r.assessor.property={status,source_ref,records:codes.map(USE_CODE=>({USE_CODE}))};
 return r;
}
test("exact Washington residential codes expose parcel context only",()=>{
 for(const [code,label] of [[11,"single-family residential"],["12","multi-family residential (2–4 units)"],[13,"multi-family residential (5 or more units)"],[14,"residential condominium"],[15,"mobile home park or court"],[19,"vacation or cabin"]]){
  const d=makeDossier(useFixture([code]));
  assert.deepEqual(d.fields.parcel_residential_class.candidates,[label]);
  assert.equal(d.fields.parcel_residential_class.status,"parcel_land_use_context");
  assert.equal(d.fields.parcel_residential_class.value,null);
  assert.equal(d.fields.dwelling_type.value,null);
  assert.match(d.fields.parcel_residential_class.notes,/458-53-030/);
 }
});
test("unknown extended or conflicting use codes do not infer parcel or unit type",()=>{
 for(const r of [useFixture([131]),useFixture(["13A"]),useFixture([12,13],{status:"multiple_records_review"}),useFixture([13],{source_ref:null}),useFixture([51])]){
  const d=makeDossier(r);
  assert.deepEqual(d.fields.parcel_residential_class.candidates,[]);
  assert.equal(d.fields.dwelling_type.value,null);
 }
});
test("apartment-like unit suffix and unresolved identity do not establish a dwelling type",()=>{
 const r=useFixture([13]);r.identity.parcel.SITUS_ADDR="100 Synthetic Ave Unit 7A";
 assert.equal(makeDossier(r).fields.dwelling_type.value,null);
 r.identity.status="ambiguous";
 assert.deepEqual(makeDossier(r).fields.parcel_residential_class.candidates,[]);
});
test("land use context cannot auto-populate a carrier dwelling answer",()=>{
 const d=makeDossier(useFixture([13]));
 const p={...GENERAL_PROFILE,pages:[{title:"Synthetic renters review",questions:[{id:"dwelling",prompt:"Dwelling type",field:"dwelling_type"},{id:"parcel",prompt:"Parcel class",field:"parcel_residential_class"}]}]};
 const r=projectQuote(d,p);
 assert.equal(r.quote_submission_authorized,false);
 assert.equal(r.pages[0].questions[0].value,null);
 assert.equal(r.pages[0].questions[1].value,null);
});

test("benchmark same-source abstention cannot complete independent comparison or support timing",()=>{
 const d=structuredClone(validationDossier);
 d.fields.purchase_date.source_ref="synthetic:shared-missing-source";
 const b={...validationBaseline,purchase_date:{...validationBaseline.purchase_date,source_ref:" synthetic:shared-missing-source "}};
 const r=trial({dossier:d,baseline:b});
 assert.equal(r.outcomes.purchase_date,"baseline_not_distinct");
 assert.equal(r.counts.baseline_not_distinct,1);
 assert.equal(r.comparison_complete,false);
 assert.equal(r.time_delta_ms,null);
 assert.equal(r.commercial_release_authorized,false);
 const independent=trial({dossier:d});
 assert.equal(independent.outcomes.purchase_date,"correctly_withheld");
 assert.equal(independent.comparison_complete,true);
});

test("malformed parcel identity cannot retain candidate status in dossier or quote projection",()=>{
 for(const value of [null,12345678901,"1234567890","123456789012","1234567890A",["12345678901"]]){
  const input=structuredClone(fixture);input.identity.parcel.ASSESSOR_N=value;
  const d=makeDossier(input);
  assert.equal(d.identity_status,"identity_mismatch");
  assert.ok(Object.values(d.fields).every(f=>f.value===null&&f.candidates.length===0));
  assert.equal(summarizeQuoteReview(d,GENERAL_PROFILE).source_candidates,0);
  assert.ok(projectQuote(d,GENERAL_PROFILE).pages.flatMap(p=>p.questions).filter(q=>q.field!==null).every(q=>q.status==="identity_unresolved"));
 }
 assert.equal(makeDossier(fixture).identity_status,"parcel_candidate");
});
