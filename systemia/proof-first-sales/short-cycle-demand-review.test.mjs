import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {normalizeAskHits,normalizeOriginalAskItem,scoutAskDemand} from './short-cycle-demand-review.mjs';
import {buildScopedPortfolio} from '../saban/revenue-swarm.mjs';
const read=p=>JSON.parse(fs.readFileSync(new URL('../../'+p,import.meta.url),'utf8'));
const now=new Date('2026-11-28T16:00:00Z');
const context={now,portfolio:buildScopedPortfolio({catalog:read('public/.well-known/evercraft-machine-catalog.json'),registry:read('registry/catalog.json')}),painIndex:read('public/.well-known/evercraft-pain-index.json')};
const hit={objectID:'12345',title:'Ask HN: Looking to hire',story_text:'We need technical SEO for our Shopify site and have a paid project.',created_at:'2026-11-27T12:00:00Z',_tags:['story','ask_hn'],url:null};
const original={id:12345,type:'story',title:hit.title,text:hit.story_text,time:Math.floor(Date.parse(hit.created_at)/1000)};
test('explicit hiring request yields a source-bound unverified research signal',()=>{const r=normalizeAskHits([hit,hit],now);assert.equal(r.length,1);assert.equal(r[0].source_kind,'public_hiring');assert.equal(r[0].demand_evidence_ref,'https://news.ycombinator.com/item?id=12345');});
test('old, closed, job seeker, link story, generic monthly thread and no demand excluded',()=>{for(const x of [{created_at:'2026-10-01'},{story_text:'We are not hiring for a paid project.'},{story_text:'I am looking for work on a paid project.'},{url:'https://example.test'},{title:'Ask HN: Who is hiring?',story_text:hit.story_text},{title:'Ask HN: advice',story_text:'What is the best SEO framework?'}])assert.equal(normalizeAskHits([{...hit,...x}],now).length,0);});
test('actual catalog integration deduplicates search overlap without contact authority',async()=>{const r=await scoutAskDemand({...context,fetchFn:async u=>{if(u.origin==='https://hacker-news.firebaseio.com'){assert.equal(u.pathname,'/v0/item/12345.json');return new Response(JSON.stringify(original));}assert.equal(u.origin,'https://hn.algolia.com');assert.equal(u.searchParams.get('tags'),'ask_hn');return new Response(JSON.stringify({hits:[hit]}));}});assert.equal(r.counts.records_seen,4);assert.equal(r.counts.distinct_research_signals,1);assert.equal(r.counts.matched,1);assert.equal(r.original_source_checks.verified,1);assert.equal(r.rows[0].original_source_verified,true);assert.equal(r.rows[0].contact_authorized,false);assert.ok(r.rows[0].hypotheses.some(x=>x.key==='audit-center-website-audit-machine-v1'));});
test('all provider failures are held, not zero-demand claims',async()=>{const r=await scoutAskDemand({...context,fetchFn:async()=>new Response('',{status:429})});assert.ok(r.sources.every(x=>x.state==='held'));assert.equal(r.coverage_complete,false);});

test('original changed or closed cannot produce a stale index match',async()=>{
 const r=await scoutAskDemand({...context,fetchFn:async u=>new Response(JSON.stringify(u.origin==='https://hn.algolia.com'?{hits:[hit]}:{...original,text:'We already hired a developer for the project.'}))});
 assert.equal(r.counts.index_pointers,1);assert.equal(r.original_source_checks.closed_or_ineligible,1);
 assert.equal(r.counts.matched,0);assert.equal(r.rows.length,0);
});
test('original identity mismatch and unavailable provider remain held',async()=>{
 for(const reply of [{...original,id:54321},null]){
 const r=await scoutAskDemand({...context,fetchFn:async u=>u.origin==='https://hn.algolia.com'?new Response(JSON.stringify({hits:[hit]})):reply?new Response(JSON.stringify(reply)):new Response('',{status:429})});
 assert.equal(r.original_source_checks.held,1);assert.equal(r.counts.matched,0);
 }
});
test('original body replaces stale indexed description rather than blending evidence',()=>{
 const pointer=normalizeAskHits([hit],now)[0];
 const r=normalizeOriginalAskItem({...original,text:'We have a paid project for short form video editing and need help this week.'},pointer,now);
 assert.ok(r.demand_text.includes('short form video editing'));assert.ok(!r.demand_text.includes('technical SEO'));
 for(const variant of [{deleted:true},{dead:true},{url:'https://example.test'},{type:'comment'},{id:54321},{time:1}]){
 assert.equal(normalizeOriginalAskItem({...original,...variant},pointer,now),null);
 }
});
test('bounded original verification preserves unprocessed coverage',async()=>{
 const hits=[hit,{...hit,objectID:'12346',created_at:'2026-11-27T13:00:00Z'}];
 const r=await scoutAskDemand({...context,maxOriginals:1,fetchFn:async u=>new Response(JSON.stringify(u.origin==='https://hn.algolia.com'?{hits}:{...original,id:12346,time:Math.floor(Date.parse(hits[1].created_at)/1000)}))});
 assert.equal(r.original_source_checks.attempted,1);assert.equal(r.original_source_checks.unprocessed,1);
 assert.equal(r.coverage_complete,false);assert.equal(r.rows[0].prospect_key,'hn:12346');
});

import {planCommercialAcquisition} from '../saban/commercial-acquisition-review.mjs';
test('actual original-source producer receipt is accepted by existing commercial allocator',async()=>{
 const receipt=await scoutAskDemand({...context,fetchFn:async u=>new Response(JSON.stringify(u.origin==='https://hn.algolia.com'?{hits:[hit]}:original))});
 const r=planCommercialAcquisition({receipts:{short_cycle:receipt},now});
 assert.equal(r.lanes.find(x=>x.key==='short_cycle_requests').state,'bounded_observation');
 assert.equal(r.lanes.find(x=>x.key==='short_cycle_requests').scope_matches,1);
 assert.deepEqual(r.recommendations.slice(0,2).map(x=>x.lane),['findmypart_direct','short_cycle_requests']);
 assert.equal(r.execution_authorized,false);
});
