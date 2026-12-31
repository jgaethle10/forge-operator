import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const root=process.cwd();
const read=relative=>readFileSync(join(root,relative),'utf8');
const html=read('public/evermaps/index.html');
const js=read('public/evermaps/app.js');
const css=read('public/evermaps/style.css');
const docker=read('Dockerfile');
const server=read('server.ts');

test('EverMaps has a real, independently owned static entry point and same-origin API',()=>{
 assert.match(html,/<title>EverMaps \| Evercraft Owned Preview<\/title>/);
 assert.match(html,/src="\.\/app.js"/);
 assert.match(html,/href="\.\/style.css"/);
 assert.match(js,/fetch\('\/api\/evermaps\/incidents\/pnw'/);
 assert.match(server,/registerEvermapsIncidentRoutes\(app/);
 assert.match(docker,/COPY --from=build \/app\/dist \.\/dist/);
});
test('No legacy platform SDK, hosting endpoint, geofence, payment or fake rewards appear in owned page',()=>{
 for(const file of [html,js,css]){
  assert.doesNotMatch(file, /base44|@base44|functions\.invoke|entities\.[A-Za-z]+\.list|stripe\.com|points_awarded/i);
 }
 assert.match(html,/No marker is an official evacuation order/);
 assert.match(html,/no location permissions or Rewards Points used/i);
});
test('Source errors fail closed, rather than showing stale records as active',()=>{
 assert.match(js,/state\.records=\[\];/);
 assert.match(js,/sourceState='unavailable'/);
 assert.match(js,/Official incident source unavailable/);
 assert.match(js,/json\.guarantees\?\.current_feed_is_burning_confirmation!==false/);
 assert.match(js,/json\.count!==json\.records\.length/);
 assert.match(js,/state\.lastFetch=Date\.now\(\)/);
 assert.match(js,/now-Date\.parse\(r\.modified_at_utc\)<14\*86400000/);
 assert.doesNotMatch(js,/actively burning|confirmed flame front/i);
});
test('Mobile controls, source attribution and map provider boundaries are present',()=>{
 assert.match(html,/OpenStreetMap contributors/);
 assert.match(js,/https:\/\/tile\.openstreetmap\.org\//);
 assert.match(js,/pointerdown/);
 assert.match(js,/pointermove/);
 assert.match(js,/addEventListener\('keydown'/);
 assert.match(css,/@media\(max-width:640px\)/);
 assert.match(html,/aria-label="Zoom in"/);
 assert.match(html,/aria-label="Zoom out"/);
 assert.match(html,/aria-label="Show NIFC incident reports"/);
});
test('The static release defaults to noindex until independently verified and approved',()=>{
 assert.match(html,/name="robots" content="noindex,nofollow"/);
 assert.match(html,/OWNED RUNTIME PREVIEW/);
 assert.match(html,/not an emergency operations product/);
});

test('public-domain natural-earth geography is bundled and credited as the raster fallback',()=>{
 const land=JSON.parse(read('public/evermaps/pnw-land.geojson'));
 assert.equal(land.type,'FeatureCollection');
 assert.equal(land.metadata.rights,'public domain');
 assert.equal(land.metadata.source,'Natural Earth 1:50m land');
 assert.ok(land.features.length>=15);
 assert.ok(land.features.every(f=>f.geometry?.type==='Polygon'));
 assert.match(html,/id="em-fallback"/);
 assert.match(html,/Natural Earth \(public domain\)/);
 assert.match(js,/fetch\('\.\/pnw-land\.geojson'/);
 assert.match(js,/function renderFallback\(\)/);
 assert.match(js,/function updateTileCoverage\(\)/);
 assert.match(css,/\.em-fallback\{/);
});

test('Pages staging is path-relative and reuses the exact owned NIFC normalization implementation',()=>{
 assert.equal(read('public/evermaps/incident-source.mjs'),read('systemia/evermaps/incident-source.mjs'));
 assert.match(js,/location\.hostname==='jgaethle10\.github\.io'/);
 assert.match(js,/fetchWfigs\(\{timeoutMs:14000\}\)/);
 assert.match(html,/href="\.\/style.css"/);
 assert.match(html,/src="\.\/app.js"/);
 assert.match(js,/fetch\('\.\/pnw-land\.geojson'/);
 assert.doesNotMatch(html,/href="\/evermaps\//);
});

test('Yakima community preview connects existing source-backed paths without a new app or authority',()=>{
 const panel=html.match(/<section class="em-community" id="yakima-community"[\s\S]*?<\/section>/)?.[0];
 assert.ok(panel);
 assert.equal((panel.match(/<details(?: open)?>/g)||[]).length,3);
 assert.equal((panel.match(/<details class="em-place" data-place-id=/g)||[]).length,3);
 const existing=['faie','rewards','chum/products/aliev','chum/products/eventwave','chum/products/evercraft-circles','chum/products/evercraft-home'];
 for(const path of existing){
  assert.ok(panel.includes('href="../'+path+'/"'),path);
  assert.ok(read('public/'+path+'/index.html').length>0,path);
 }
 assert.match(panel,/Synthetic founding-partner preview/);
 assert.match(panel,/not a verified event calendar/);
 assert.match(panel,/Participation does not require a purchase/);
 assert.match(panel,/not a municipal service/);
 assert.match(panel,/current runtime availability is not established/);
 assert.match(panel,/not a parcel or business map/);
 assert.doesNotMatch(panel,/<(?:form|script|iframe|input)\b|rivet|points_awarded/i);
 assert.match(css,/@media\(max-width:850px\)\{\.em-community-grid,\.em-community-site\{grid-template-columns:1fr\}\}/);
});
test('Public example preserves evidence limits and unknowns',()=>{
 const panel=html.match(/<section class="em-community" id="yakima-community"[\s\S]*?<\/section>/)?.[0];
 assert.ok(panel);
 assert.equal((panel.match(/CHECKED DEC 29, 2026/g)||[]).length,3);
 assert.match(panel,/Meeting space is not parcel area or parking area/);
 assert.match(panel,/href="https:\/\/www\.yakimacenter\.com\/yakima-center-find"/);
 assert.equal((panel.match(/<dd>Unknown<\/dd>/g)||[]).length,9);
 assert.equal((panel.match(/<dd>Not established<\/dd>/g)||[]).length,3);
 assert.match(panel,/no real offers or points are activated/);
 assert.match(panel,/no affiliation or endorsement is implied/i);
});

test('Yakima public-place consumer joins exact property and FAIE point receipts, with review only',async()=>{
 const {projectYakimaPlaceEvidence:project}=await import('../systemia/evermaps/yakima-place-evidence.mjs');
 const county='https://maps.yakimacounty.us/server/rest/services/Assessor/Taxlots/FeatureServer/2';
 const addressSource='https://maps.yakimacounty.us/server/rest/services/Addressing/BuildingAddresses/FeatureServer/0';
 const footprintSource='https://maps.yakimacounty.us/server/rest/services/Assessor/Taxlots/MapServer/5';
 const zoneSource='https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/28';
 const asOf='2026-12-29T23:00:00Z',retrieved_at='2026-12-29T20:00:00Z';
 // Invented test parcel, point and zone: not facts about any of the named facilities.
 const point={latitude:46.6,longitude:-120.5,parcel_number:'00000000001',method:'building_footprint',address_object_id:1,footprint_object_id:2,source_ref:addressSource+'#objectid=1; '+footprintSource+'#objectid=2'};
 const property={schema:'evercraft.insurance.yakima-research.v1',retrieved_at,human_review_required:true,quote_submission_authorized:false,request_persisted:false,identity:{status:'parcel_candidate',source_ref:county,human_review_required:true,parcel:{ASSESSOR_N:'00000000001',SITUS_ADDR:'10 N 8TH ST',SITUS_CITY:'YAKIMA',OWNER_NAME:'SYNTHETIC PRIVATE MARKER'}},building_point:{status:'footprint_point_candidate',human_review_required:true,building_point_verified:false,source_ref:addressSource,footprint_source_ref:footprintSource,point}};
 const fema={schema:'evercraft.faie.fema-flood-point.v1',source_family:'fema-effective-nfhl',evidence_state:'REPORTED',status:'mapped_hazard_polygon_at_point',field_verification_required:true,decision_authority:false,publication_authority:false,retrieved_at,coordinates:{latitude:46.6,longitude:-120.5},source_urls:[zoneSource],hazard_polygons:[{flood_zone:'AE'}]};
 const run=(patch={})=>project({placeId:'yakima-convention-center',propertyReceipt:property,femaReceipt:fema,asOf,...patch});
 const good=run();
 assert.equal(good.fema_zone.value,'AE');
 assert.equal(good.parcel.value,'00000000001');
 assert.equal(good.publication_authorized,false);
 assert.equal(good.site_decision_authorized,false);
 assert.equal(good.source_authentication_verified,false);
 assert.equal(good.merchant_activation_authorized,false);
 assert.ok(!JSON.stringify(good).includes('SYNTHETIC PRIVATE MARKER'));
 assert.equal(run({placeId:'yakima-air-terminal'}).parcel.status,'target_scope_unresolved');
 assert.equal(run({placeId:'yakima-central-library'}).parcel.value,null);
 assert.equal(run({propertyReceipt:null}).parcel.value,null);
 assert.equal(run({propertyReceipt:{...property,building_point:{...property.building_point,point:{...point,parcel_number:'00000000002'}}}}).building_point.value,null);
 assert.equal(run({femaReceipt:{...fema,coordinates:{latitude:46.7,longitude:-120.5}}}).fema_zone.value,null);
 assert.equal(run({femaReceipt:{...fema,hazard_polygons:[{flood_zone:'AE'},{flood_zone:'X'}]}}).fema_zone.value,null);
 assert.equal(run({femaReceipt:{...fema,hazard_polygons:[]}}).fema_zone.value,null);
 assert.equal(run({propertyReceipt:{...property,retrieved_at:'2027-01-01T00:00:00Z'}}).parcel.value,null);
 assert.equal(run({femaReceipt:{...fema,retrieved_at:'2026-12-28T20:00:00Z'}}).fema_zone.value,null);
 assert.equal(run({propertyReceipt:{...property,identity:{...property.identity,source_ref:'https://example.invalid'}}}).parcel.value,null);
 assert.equal(run({propertyReceipt:{...property,building_point:{...property.building_point,status:'agent_asserted_point'}}}).building_point.value,null);
 assert.throws(()=>run({placeId:'unknown'}),/public_place_required/);
 assert.throws(()=>run({asOf:undefined}),/explicit_as_of_required/);

 const {projectYakimaEnergyContext:energy}=await import('../systemia/evermaps/yakima-place-evidence.mjs');
 const record={private_detail:'SYNTHETIC COMMERCIAL ROW'};
 const snapshot={response_profile:'rivet_report_snapshot_v1',evidence_state:'SOURCE_BACKED_OWNED_DOMAIN_ENGINE',access_policy:{tier:'team',authority:'systemia_machine',commercial_access:true},matched_address:'10 N 8th St, Yakima, WA 98901',requested_address:'10 N 8th St, Yakima, WA 98901',state:'WA',city:'Yakima',postal_code:'98901',retrieved_at,latitude:46.6001,longitude:-120.5,source_coverage_manifest:{schema:'evercraft.rivet.source-coverage.v1',generated_at:retrieved_at,domains:{charging_inventory:{state:'CONNECTED',record_count:1},observed_sessions:{state:'OBSERVED_VERIFIED',record_count:1},traffic:{state:'NOT_OBSERVABLE',record_count:0},utility_tariff:{state:'CONNECTED_CANDIDATE_NOT_SERVICE_POINT_VERIFIED',record_count:1},incentives:{state:'CONNECTED_ELIGIBILITY_UNVERIFIED',record_count:1}}},chargers:[record],nearby_observed_usage:[record],traffic:[],utility_rate_candidates:[record],incentives:[record]};
 const erun=(patch={})=>energy({placeId:'yakima-convention-center',propertyReceipt:property,alievSnapshot:snapshot,asOf,...patch});
 const e=erun();
 assert.equal(e.status,'regional_context_candidate_review_required');
 assert.equal(e.scope,'internal_review_only');
 assert.equal(e.context.charging_inventory,'candidate_context_present');
 assert.equal(e.context.observed_sessions,'candidate_context_present');
 assert.equal(e.context.traffic,'not_observable');
 assert.equal(e.context.utility_tariff,'candidate_context_present');
 assert.equal(e.context.incentives,'candidate_context_present');
 assert.equal(e.context.measured_site_demand,null);
 assert.equal(e.context.service_capacity,null);
 assert.equal(e.context.roi,null);
 assert.equal(e.publication_authorized,false);
 assert.equal(e.public_data_rights_verified,false);
 assert.equal(e.site_decision_authorized,false);
 assert.equal(e.source_authentication_verified,false);
 assert.ok(!JSON.stringify(e).includes('SYNTHETIC COMMERCIAL ROW'));
 assert.equal(erun({propertyReceipt:null}).status,'identity_unresolved');
 assert.equal(erun({placeId:'yakima-air-terminal'}).context,null);
 assert.equal(erun({alievSnapshot:null}).status,'snapshot_missing');
 assert.equal(erun({alievSnapshot:{...snapshot,latitude:46.7}}).status,'geocode_separation_requires_review');
 assert.equal(erun({alievSnapshot:{...snapshot,matched_address:'102 N 3rd St, Yakima, WA 98901'}}).context,null);
 assert.equal(erun({alievSnapshot:{...snapshot,access_policy:{commercial_access:false}}}).context,null);
 assert.equal(erun({alievSnapshot:{...snapshot,retrieved_at:'2027-01-01T00:00:00Z'}}).context,null);
 assert.equal(erun({alievSnapshot:{...snapshot,retrieved_at:'2026-12-28T20:00:00Z'}}).context,null);
 assert.equal(erun({alievSnapshot:{...snapshot,nearby_observed_usage:[]}}).context.observed_sessions,'unresolved');
 assert.equal(erun({alievSnapshot:{...snapshot,traffic:[record]}}).context.traffic,'unresolved');
 assert.equal(erun({alievSnapshot:{...snapshot,source_coverage_manifest:{...snapshot.source_coverage_manifest,domains:{...snapshot.source_coverage_manifest.domains,observed_sessions:{state:'NOT_OBSERVABLE',record_count:1}}}}}).context.observed_sessions,'unresolved');

});

test('Yakima resource directory is source-linked, bilingual-labelled and independent of Rewards enrollment',async()=>{
 const panel=html.match(/<section class="em-community" id="yakima-community"[\s\S]*?<\/section>/)?.[0];
 assert.ok(panel);
 const targets={
  'sbdc-yakima':'https://wsbdc.org/advisor-location/yakima/',
  'yvl-business':'https://www.yvl.org/e-resources-a-z/business-resources/',
  'esd-yakima':'https://esd.wa.gov/jobs-and-training/labor-market-information/reports-and-research/labor-market-county-profiles/yakima-county-profile',
  'worksource-worker':'https://southcentralworkforce.org/worksource-worker/',
  'worksource-business':'https://southcentralworkforce.org/worksource-business/',
  'yvl-career':'https://www.yvl.org/services/other-library-services/',
  'yvc-resources':'https://yvcc.edu/services/community-support-services.php',
  'transit-schedules':'https://yakimatransit.org/schedules/',
  'volunteer-yakima':'https://www.uwcw.org/join-our-team'
 };
 const links=[...panel.matchAll(/data-resource-id="([^"]+)" href="([^"]+)"/g)];
 assert.equal(links.length,9);
 assert.deepEqual(Object.fromEntries(links.map(m=>[m[1],m[2]])),targets);
 assert.equal((panel.match(/data-resource-category=/g)||[]).length,3);
 assert.equal((panel.match(/lang="es"/g)||[]).length,4);
 assert.match(panel,/Links reviewed December 29, 2026/);
 assert.match(panel,/No registration, payment, purchase or location access is needed/);
 assert.match(panel,/No benefit, job, volunteer placement or savings is promised/);
 const rewards=await import('../public/rewards/model.mjs');
 assert.deepEqual(rewards.discover({market:'sandbox-yakima'}),[]);
 const demo=rewards.discover({market:'sandbox-yakima',demo:true});
 assert.equal(demo.length,3);
 assert.ok(demo.every(item=>item.synthetic===true&&item.participating===false&&item.offer_active===false));
 assert.ok(demo.every(item=>!Object.hasOwn(targets,item.id)));
 assert.match(css,/\.em-community-resources\{/);
});

test('Needs entry reuses existing CHUM POST and does not duplicate the matching engine or initiate actions',()=>{
 const need=html.match(/<section class="em-community em-need" id="yakima-need"[\s\S]*?<\/section>/)?.[0];
 assert.ok(need);
 assert.match(need,/maxlength="240"/);
 assert.match(need,/Do not enter names, addresses, phone numbers/);
 assert.match(need,/Household Fabric local opportunity feed/);
 assert.doesNotMatch(need,/<form\b/);
 assert.match(js,/fetch\('\/api\/discover',\{method:'POST'/);
 assert.match(js,/JSON\.stringify\(\{problem:q,limit:8\}\)/);
 assert.match(js,/publicKeys\.has\(row\?\.product_key\)/);
 assert.match(js,/Static preview: local suggestions only/);
 assert.match(js,/Discovery service unavailable\. Local suggestions remain available/);
 assert.match(js,/request!==generation/);
 assert.match(js,/www\.worksourcewa\.com/);
 assert.match(js,/chum\/products\/opportunity-fabric\//);
 assert.match(css,/\.em-need-entry\{flex-direction:column\}/);
 for(const key of ['career-command','opportunity-fabric','evercraft-property-services','contractor-cloud','evernest','eventwave','evercraft-rewards','aliev','faie','evercraft-circles','evercraft-home','evercraft-front-door'])assert.ok(read('public/chum/products/'+key+'/index.html').length>0,key);
});

test('Yakima capacity review reuses Opportunity Fabric and retains consent, geography and privacy boundaries',async()=>{
 const {reviewYakimaCapacity:review}=await import('../systemia/evermaps/yakima-capacity-review.mjs');
 const {buildPublicListing}=await import('../systemia/opportunity-fabric/engine.mjs');
 const asOf='2026-12-29T23:00:00Z';
 const listing=buildPublicListing({listing_id:'synthetic-print',owner_id:'synthetic-private-owner',title:'Synthetic private title',offers:['screen printing'],needs:['apparel designs'],capabilities:['screen printing'],geography:{city:'Yakima',region:'Washington',country:'US'},protected_material_present:true});
 const approved={listing,routing_consent:'approved_safe_metadata',record_state:'active',do_not_contact:false,availability:'available',reviewed_at:'2026-12-29T20:00:00Z',expires_at:'2026-12-30T20:00:00Z',private_notes:'SYNTHETIC SECRET'};
 const run=(candidates=[approved],patch={})=>review({have:['apparel designs'],need:['screen printing','distribution'],candidates,asOf,...patch});
 const out=run();
 assert.equal(out.matches.length,1);
 assert.deepEqual(out.matches[0].requested_capabilities,['screen printing']);
 assert.deepEqual(out.matches[0].offered_capabilities,['apparel designs']);
 assert.deepEqual(out.unmatched_needs,['distribution']);
 assert.equal(out.matches[0].state,'candidate_requires_protected_connection_and_review');
 for(const key of ['source_authentication_verified','availability_verified','publication_authorized','outreach_authorized','payment_authorized','protected_material_disclosed'])assert.equal(out[key],false,key);
 for(const secret of ['SYNTHETIC SECRET','synthetic-private-owner','Synthetic private title','synthetic-print'])assert.ok(!JSON.stringify(out).includes(secret),secret);
 const rejected=[
 {...approved,routing_consent:'not_requested'},
 {...approved,record_state:'hold'},
 {...approved,do_not_contact:true},
 {...approved,availability:'booked'},
 {...approved,expires_at:asOf},
 {...approved,reviewed_at:'2026-12-20T00:00:00Z'},
 {...approved,reviewed_at:'2026-12-30T00:00:00Z'},
 {...approved,listing:{...listing,protected_material_disclosed:true}},
 {...approved,listing:{...listing,geography:{city:'Seattle',region:'Washington',country:'US'}}},
 {...approved,listing:{...listing,offers:[],needs:[],capabilities:[]}}
 ];
 for(const c of rejected)assert.equal(run([c]).matches.length,0);
 assert.equal(run([approved,approved]).matches.length,0);
 assert.equal(run([]).matches.length,0);
 assert.deepEqual(run([]).unmatched_needs,['screen printing','distribution']);
 assert.throws(()=>run([approved],{asOf:null}),/explicit_as_of_required/);
 assert.throws(()=>run([approved],{have:[],need:[]}),/have_or_need_required/);
 assert.throws(()=>run([approved],{have:['123456789']}),/bounded_safe_tags_required/);
 assert.equal(run([approved],{need:[]}).matches.length,1);
 // Same candidate, materially different request: distinct engine match IDs.
 const different=run([approved],{need:['screen printing','shipping']});
 assert.notEqual(different.matches[0].match_id,out.matches[0].match_id);
 assert.deepEqual(different.unmatched_needs,['shipping']);
 const replay=run([approved],{have:[' APPAREL DESIGNS '],need:['distribution','SCREEN PRINTING','distribution']});
 assert.equal(replay.matches[0].match_id,out.matches[0].match_id);
 assert.notEqual(run([approved],{have:[]}).matches[0].match_id,out.matches[0].match_id);
 assert.equal(run([{...approved,listing:{...listing,listing_id:'review-query:reserved'}}]).matches.length,0);
 assert.match(out.matches[0].match_id,/^[a-f0-9]{24}$/);
});

test('Needs search uses explicit catalog disclosure, with local fallback and essential-assistance override',()=>{
 const need=html.match(/<section class="em-community em-need" id="yakima-need"[\s\S]*?<\/section>/)?.[0];
 assert.ok(need);
 assert.match(need,/id="em-need-catalog" type="button"/);
 assert.match(need,/Find resources, example buttons and Enter keep your search text in this browser/);
 assert.match(js,/async function search\(sendDescription=false\)/);
 assert.match(js,/button\.addEventListener\('click',\(\)=>search\(false\)\)/);
 assert.match(js,/catalog\.addEventListener\('click',\(\)=>search\(true\)\)/);
 const consumer=js.slice(js.indexOf('function communityNeeds()'));
 assert.ok(consumer.indexOf('const essential=essentialLinks(q)')<consumer.indexOf("fetch('/api/discover'"));
 assert.match(consumer,/if\(!sendDescription\)return;\s*const response=await fetch\('\/api\/discover'/);
 assert.match(consumer,/Browse the local resource directory/);
 assert.match(consumer,/fetch\('\/api\/household-fabric\/yakima\/today\?view=needs',\{signal,cache:'no-store',credentials:'omit'/);
});
