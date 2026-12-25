import test from "node:test";
import assert from "node:assert/strict";
import {prepareFloodWorksheet as prepare} from "./flood-worksheet.mjs";
const asOf="2026-12-17T00:00:00.000Z";
const point={latitude:46.5,longitude:-120.5,method:"building_rooftop",source_ref:"synthetic:building"};
const sample=()=>({schema:"evercraft.faie.fema-flood-point.v1",source_family:"fema-effective-nfhl",
 coordinates:{latitude:point.latitude,longitude:point.longitude},retrieved_at:asOf,
 source_urls:["https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/28"],
 status:"mapped_hazard_polygon_at_point",hazard_polygons:[{flood_zone:"AE"}],
 panel_lookup_status:"returned",firm_panels:[{firm_panel:"synthetic",effective_date:"2020-01-01"}]});
const run=(r,extra={})=>prepare({point,asOf,collect:async()=>r,...extra});
test("single mapped zone retains evidence and review requirement",async()=>{const r=await run(sample());assert.equal(r.fields.flood_zone.value,"AE");assert.equal(r.flood_lookup.context.point_source_ref,point.source_ref);assert.equal(r.human_review_required,true);assert.equal(r.quote_submission_authorized,false)});
test("centroid never invokes collector",async()=>{let called=false;const r=await run(sample(),{point:{...point,method:"address_centroid"},collect:async()=>{called=true}});assert.equal(called,false);assert.equal(r.fields.flood_zone.value,null)});
test("numeric coordinate strings rejected",async()=>{assert.equal((await run(sample(),{point:{...point,latitude:"46.5"}})).flood_lookup.status,"building_point_required")});
test("source failure is not a safe flood zone",async()=>{const r=await run(sample(),{collect:async()=>{throw Error("offline")}});assert.equal(r.flood_lookup.status,"source_unavailable");assert.equal(r.fields.flood_zone.value,null)});
test("missing polygon never implies zone X",async()=>{const r=await run({...sample(),hazard_polygons:[]});assert.equal(r.fields.flood_zone.value,null)});
test("multiple polygons require review",async()=>{const r=await run({...sample(),hazard_polygons:[{flood_zone:"AE"},{flood_zone:"X"}]});assert.equal(r.flood_lookup.status,"zone_missing_or_ambiguous")});
test("missing panel requires review",async()=>{const r=await run({...sample(),firm_panels:[]});assert.equal(r.fields.flood_zone.value,null)});
test("coordinate mismatch and timestamp mismatch fail closed",async()=>{assert.equal((await run({...sample(),coordinates:{latitude:45,longitude:-120}})).flood_lookup.status,"source_contract_invalid");assert.equal((await run({...sample(),retrieved_at:"2020-01-01"})).flood_lookup.status,"source_contract_invalid")});
test("manual zone conflicting with collector stays unresolved",async()=>{const r=await run(sample(),{observations:{flood_zone:[{value:"X",kind:"secondary_record",source_ref:"synthetic:secondary",retrieved_at:asOf}]}});assert.equal(r.fields.flood_zone.status,"conflict");assert.equal(r.fields.flood_zone.value,null)});
test("existing manual zone cannot bypass source failure",async()=>{const r=await run(null,{observations:{flood_zone:[{value:"X",kind:"official_record",source_ref:"synthetic:old",retrieved_at:asOf}]}});assert.equal(r.fields.flood_zone.value,null)});
