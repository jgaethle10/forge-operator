// Review-only consumer projection, not a new collector. Reuses the existing #2972 regional research result and FAIE FEMA point result contracts. Synthetic tests do not authenticate receipts. No network, persistence, or runtime wiring.
export function projectYakimaPlaceEvidence({placeId,propertyReceipt,femaReceipt,asOf}={}){
 const places=Object.freeze({
  "yakima-convention-center":{street:"10 N 8TH ST",city:"YAKIMA"},
  "yakima-air-terminal":null, // Operator office suite is not the airport/parking parcel.
  "yakima-central-library":{street:"102 N 3RD ST",city:"YAKIMA"}
 });
 if(!Object.hasOwn(places,placeId))throw Error("public_place_required");
 const county="https://maps.yakimacounty.us/server/rest/services/Assessor/Taxlots/FeatureServer/2";
 const addressSource="https://maps.yakimacounty.us/server/rest/services/Addressing/BuildingAddresses/FeatureServer/0";
 const footprintSource="https://maps.yakimacounty.us/server/rest/services/Assessor/Taxlots/MapServer/5";
 const zoneSource="https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/28";
 const dated=t=>typeof t==="string"&&Number.isFinite(Date.parse(t));
 if(!dated(asOf))throw Error("explicit_as_of_required");
 const notFuture=t=>dated(t)&&Date.parse(t)<=Date.parse(asOf);
 const norm=v=>typeof v==="string"?v.trim().replace(/\s+/g," ").toUpperCase():"";
 const result={schema:"evercraft.evermaps.yakima-place-evidence.v1",place_id:placeId,as_of:new Date(asOf).toISOString(),parcel:{status:"unresolved",value:null},building_point:{status:"unresolved",value:null},fema_zone:{status:"unresolved",value:null},independent_review_required:true,source_authentication_verified:false,publication_authorized:false,merchant_activation_authorized:false,site_decision_authorized:false};
 const expected=places[placeId];
 if(!expected){result.parcel.status="target_scope_unresolved";return result;}
 if(!propertyReceipt)return result;
 const r=propertyReceipt,i=r.identity,p=i?.parcel;
 if(r.schema!=="evercraft.insurance.yakima-research.v1"||r.human_review_required!==true||r.quote_submission_authorized!==false||r.request_persisted!==false||!notFuture(r.retrieved_at)||i?.status!=="parcel_candidate"||i.source_ref!==county||i.human_review_required!==true||!p||typeof p.ASSESSOR_N!=="string"||!/^\d{11}$/.test(p.ASSESSOR_N)||norm(p.SITUS_ADDR)!==expected.street||norm(p.SITUS_CITY)!==expected.city){result.parcel.status="receipt_or_identity_unresolved";return result;}
 result.parcel={status:"candidate_review_required",value:p.ASSESSOR_N,source_ref:county,retrieved_at:r.retrieved_at};
 const b=r.building_point,q=b?.point;
 const positive=n=>Number.isSafeInteger(n)&&n>0;
 if(b?.status!=="footprint_point_candidate"||b.human_review_required!==true||b.building_point_verified!==false||b.source_ref!==addressSource||b.footprint_source_ref!==footprintSource||!q||q.parcel_number!==p.ASSESSOR_N||q.method!=="building_footprint"||!positive(q.address_object_id)||!positive(q.footprint_object_id)||q.source_ref!==addressSource+"#objectid="+q.address_object_id+"; "+footprintSource+"#objectid="+q.footprint_object_id||!Number.isFinite(q.latitude)||!Number.isFinite(q.longitude)||q.latitude<45.8||q.latitude>47.2||q.longitude< -122||q.longitude> -119.5){result.building_point.status="receipt_or_point_unresolved";return result;}
 result.building_point={status:"candidate_review_required",value:{latitude:q.latitude,longitude:q.longitude},source_ref:q.source_ref,retrieved_at:r.retrieved_at};
 if(!femaReceipt)return result;
 const f=femaReceipt,z=f.hazard_polygons;
 if(f.schema!=="evercraft.faie.fema-flood-point.v1"||f.source_family!=="fema-effective-nfhl"||f.evidence_state!=="REPORTED"||f.status!=="mapped_hazard_polygon_at_point"||f.field_verification_required!==true||f.decision_authority!==false||f.publication_authority!==false||!notFuture(f.retrieved_at)||Date.parse(f.retrieved_at)<Date.parse(r.retrieved_at)||f.coordinates?.latitude!==q.latitude||f.coordinates?.longitude!==q.longitude||!Array.isArray(f.source_urls)||!f.source_urls.includes(zoneSource)||!Array.isArray(z)||z.length!==1||typeof z[0]?.flood_zone!=="string"||!/^[A-Z0-9 ]{1,24}$/.test(z[0].flood_zone)){result.fema_zone.status="receipt_or_zone_unresolved";return result;}
 result.fema_zone={status:"point_classification_candidate_review_required",value:z[0].flood_zone,source_ref:zoneSource,retrieved_at:f.retrieved_at};
 return result;
}

// Internal consumer only: reuse AliEV source-engine snapshot semantics; no new source collection or public commercial data exposure.
export function projectYakimaEnergyContext({placeId,propertyReceipt,alievSnapshot,asOf}={}){
 const base=projectYakimaPlaceEvidence({placeId,propertyReceipt,asOf});
 const result={schema:"evercraft.evermaps.yakima-energy-context.v1",place_id:base.place_id,as_of:base.as_of,status:"identity_unresolved",scope:"internal_review_only",context:null,independent_review_required:true,source_authentication_verified:false,public_data_rights_verified:false,publication_authorized:false,site_decision_authorized:false};
 if(base.building_point.value===null)return result;
 if(!alievSnapshot){result.status="snapshot_missing";return result;}
 const s=alievSnapshot,m=s.source_coverage_manifest;
 const norm=v=>typeof v==="string"?v.trim().toUpperCase().replace(/[,.]/g,"").replace(/\s+/g," "):"";
 const addresses=placeId==="yakima-convention-center"?["10 N 8TH ST YAKIMA WA 98901","10 NORTH 8TH STREET YAKIMA WA 98901","10 N 8TH STREET YAKIMA WA 98901"]:["102 N 3RD ST YAKIMA WA 98901","102 NORTH 3RD STREET YAKIMA WA 98901","102 N 3RD STREET YAKIMA WA 98901"];
 const date=t=>typeof t==="string"&&Number.isFinite(Date.parse(t));
 if(s.response_profile!=="rivet_report_snapshot_v1"||s.evidence_state!=="SOURCE_BACKED_OWNED_DOMAIN_ENGINE"||s.access_policy?.tier!=="team"||s.access_policy?.authority!=="systemia_machine"||s.access_policy?.commercial_access!==true||!addresses.includes(norm(s.matched_address))||!addresses.includes(norm(s.requested_address))||s.state!=="WA"||norm(s.city)!=="YAKIMA"||s.postal_code!=="98901"||!date(s.retrieved_at)||Date.parse(s.retrieved_at)>Date.parse(base.as_of)||Date.parse(s.retrieved_at)<Date.parse(base.parcel.retrieved_at)||m?.schema!=="evercraft.rivet.source-coverage.v1"||m.generated_at!==s.retrieved_at||!Number.isFinite(s.latitude)||!Number.isFinite(s.longitude)||s.latitude<45.8||s.latitude>47.2||s.longitude< -122||s.longitude> -119.5){result.status="snapshot_identity_or_provenance_unresolved";return result;}
 // Distinct geocodes may differ. A bounded proximity test admits regional context only, never a parcel/service-point join.
 const q=base.building_point.value,rad=x=>x*Math.PI/180;
 const h=Math.sin(rad(s.latitude-q.latitude)/2)**2+Math.cos(rad(q.latitude))*Math.cos(rad(s.latitude))*Math.sin(rad(s.longitude-q.longitude)/2)**2;
 const meters=6371000*2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));
 if(meters>100){result.status="geocode_separation_requires_review";return result;}
 const domains=m.domains;
 const coverage=(key,allowed,rows)=>{
  const d=domains?.[key];
  if(!d||!allowed.includes(d.state)||!Number.isSafeInteger(d.record_count)||d.record_count<0||!Array.isArray(rows)||rows.length!==d.record_count)return "unresolved";
  if(d.state==="NOT_OBSERVABLE")return d.record_count===0?"not_observable":"unresolved";
  return d.record_count>0?"candidate_context_present":"unresolved";
 };
 result.status="regional_context_candidate_review_required";
 // No private commercial rows, counts, session totals, addresses or financial estimates cross the consumer boundary.
 result.context={retrieved_at:s.retrieved_at,geocode_scope:"within_100m_of_candidate_building_point_not_parcel_verified",charging_inventory:coverage("charging_inventory",["CONNECTED","NOT_OBSERVABLE"],s.chargers),observed_sessions:coverage("observed_sessions",["OBSERVED_VERIFIED","NOT_OBSERVABLE"],s.nearby_observed_usage),traffic:coverage("traffic",["CONNECTED","NOT_OBSERVABLE"],s.traffic),utility_tariff:coverage("utility_tariff",["CONNECTED_CANDIDATE_NOT_SERVICE_POINT_VERIFIED","NOT_OBSERVABLE"],s.utility_rate_candidates),incentives:coverage("incentives",["CONNECTED_ELIGIBILITY_UNVERIFIED","NOT_OBSERVABLE"],s.incentives),measured_site_demand:null,service_capacity:null,roi:null};
 return result;
}
