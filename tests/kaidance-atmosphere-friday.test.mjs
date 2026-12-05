import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fridayWindow,crossrefRows,rssRows,discoverySources,runFridayAtmosphere} from '../systemia/organism/kaidance-atmosphere-friday.mjs';
const now=new Date('2026-12-11T16:00:00Z');
const window=fridayWindow(now);
const record={DOI:'10.1234/cloud.1',title:['Arctic cloud formation'],type:'posted-content',published:{'date-parts':[[2026,12,10]]}};
const cross={message:{items:[record,record,{...record,DOI:'10.1234/old',published:{'date-parts':[[2026,11,1]]}}]}};
const rss='<rss><channel><item><title>New storm observations</title><link>https://science.nasa.gov/storm/</link><pubDate>Thu, 10 Dec 2026 12:00:00 GMT</pubDate></item></channel></rss>';
test('Friday Pacific morning gate, catchup and daylight saving',()=>{
 assert.equal(fridayWindow('2026-12-11T15:59:59Z').due,false);
 assert.equal(window.edition,'2026-12-11');
 assert.equal(window.start,'2026-12-05');
 assert.equal(fridayWindow('2026-12-13T20:00Z').edition,'2026-12-11');
 assert.equal(fridayWindow('2027-07-09T14:59Z').edition,'2027-07-02');
 assert.equal(fridayWindow('2027-07-09T15:00Z').edition,'2027-07-09');
});
test('metadata filters old, partial-date and non-weather records without certifying peer review',()=>{
 const x=crossrefRows({message:{items:[record,{...record,published:{'date-parts':[[2026,12]]}},{...record,title:['Unrelated topic']}] }},window);
 assert.equal(x.length,1);assert.equal(x[0].peer_review_status,'not_independently_verified');
});
test('RSS restricts source hostname and rejects non-RSS or DTD',()=>{
 assert.equal(rssRows(rss,window,'science.nasa.gov').length,1);
 assert.equal(rssRows(rss.replace('science.nasa.gov','other.example'),window,'science.nasa.gov').length,0);
 assert.throws(()=>rssRows('<!DOCTYPE rss>'+rss,window,'science.nasa.gov'));
 assert.throws(()=>rssRows('<html>blocked</html>',window,'science.nasa.gov'));
});
test('official source registry contains both distinct NASA Earth Observatory feeds',()=>{
 const sources=discoverySources(window);
 assert.equal(sources.length,4);
 assert.equal(new Set(sources.map(s=>s.key)).size,4);
 assert.equal(sources.find(s=>s.key==='nasa_natural_events').url,'https://science.nasa.gov/feed/earth-observatory/natural-events');
});
test('opt-in, partial coverage, deduplication, durable receipt and no publication',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'atmosphere-test-'));let calls=0;
 const fetchImpl=async url=>{calls++;if(url.includes('crossref'))return new Response(JSON.stringify(cross));if(url.includes('nasa.gov'))return new Response(rss);return new Response('unavailable',{status:503})};
 const args={enabled:true,companyOutDir:path.join(root,'kaidance-company-heartbeat'),now,fetchImpl};
 try{
  assert.equal((await runFridayAtmosphere({...args,enabled:false})).status,'not_admitted');
  assert.equal((await runFridayAtmosphere({...args,githubActions:true})).status,'not_admitted');assert.equal(calls,0);
  const first=await runFridayAtmosphere(args);assert.equal(first.status,'discovery_recorded');assert.equal(first.candidates,2);assert.equal(first.source_coverage,'partial');assert.equal(calls,4);
  const packet=JSON.parse(fs.readFileSync(path.join(root,'kaidance-atmosphere-friday',window.edition,'discovery.json')));
  const storm=packet.candidates.find(x=>x.key==='https://science.nasa.gov/storm/');
  assert.deepEqual(storm.discovery_sources,['nasa_earth_observatory','nasa_natural_events']);
  assert.equal(packet.source_receipts.length,4);
  assert.equal(packet.publication_authorized,false);assert.equal(packet.journal_delivery_verified,false);
  assert.equal(packet.editorial_shortlist_completed,false);assert.equal(packet.candidates[0].key_findings,null);
  const again=await runFridayAtmosphere(args);assert.equal(again.status,'discovery_already_recorded');assert.equal(again.receipt_sha256,first.receipt_sha256);assert.equal(calls,4);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
test('all-source failure retries only after one hour and caps attempts',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'atmosphere-test-'));let calls=0;
 const args={enabled:true,companyOutDir:path.join(root,'kaidance-company-heartbeat'),now,fetchImpl:async()=>{calls++;throw Error('offline')}};
 try{
  assert.equal((await runFridayAtmosphere(args)).status,'all_sources_held');
  assert.equal((await runFridayAtmosphere(args)).status,'retry_held');
  for(let n=1;n<=2;n++)assert.equal((await runFridayAtmosphere({...args,now:new Date(+now+n*3600000)})).status,'all_sources_held');
  assert.equal((await runFridayAtmosphere({...args,now:new Date(+now+3*3600000)})).status,'retry_held');assert.equal(calls,12);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
