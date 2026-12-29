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
