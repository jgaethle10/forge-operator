import test from 'node:test';
import assert from 'node:assert/strict';
import {EDITORIAL_FEEDS,parseEditorialRss,collectEditorialLeads,captureEditorialSources,prepareEditorialResearch} from './editorial-discovery.mjs';
const now='2026-12-15T19:00:00Z',f=EDITORIAL_FEEDS[0];
const item=(title='NASA &amp; science',url='https://www.nasa.gov/news-release/example/',date='Tue, 15 Dec 2026 12:00:00 GMT')=>'<item><title>'+title+'</title><link>'+url+'</link><pubDate>'+date+'</pubDate></item>';
const rss=(...items)=>'<rss version="2.0"><channel>'+items.join('')+'</channel></rss>';
test('fresh source publication remains an unverified event lead',()=>{const [r]=parseEditorialRss(rss(item()),f,now);assert.equal(r.headline,'NASA & science');assert.equal(r.event_at,null);assert.equal(r.truth_state,'REPORTED');assert.equal(r.publication_authority,false);});
test('canonical duplicate, stale, future, unzoned and foreign host excluded',()=>{const r=parseEditorialRss(rss(item(),item('Duplicate','https://www.nasa.gov/news-release/example/?x=1'),item('Old','https://www.nasa.gov/old','Mon, 1 Dec 2026 12:00:00 GMT'),item('Future','https://www.nasa.gov/future','Wed, 16 Dec 2026 12:00:00 GMT'),item('No zone','https://www.nasa.gov/none','15 Dec 2026 12:00:00'),item('Foreign','https://example.org/news')),f,now);assert.equal(r.length,1);});
test('unsafe XML and non-feed response reject',()=>{for(const x of ['<!DOCTYPE rss [<!ENTITY x SYSTEM "file:///etc/passwd">]>'+rss(item()),'<html>error</html>','<rss><channel><item></channel></rss>'])assert.throws(()=>parseEditorialRss(x,f,now));});
test('feed failure does not manufacture empty success or grant authority',async()=>{const r=await collectEditorialLeads({now,fetchImpl:async url=>url===f.url?new Response(rss(item())):new Response('',{status:503})});assert.equal(r.leads.length,1);assert.deepEqual(r.receipts.map(x=>x.status),['pass','failed']);assert.equal(r.receipts[1].lead_count,null);});

test('research packet binds inert excerpts to exact capture, never promotes claims',async()=>{
 const leads=parseEditorialRss(rss(item()),f,now).map(x=>({...x,current_cycle:true}));
 const paragraph='This example source describes a future mission concept &amp; identifies an unresolved engineering question.';
 const html='<html><article><p>'+paragraph+'</p></article></html>';
 const capture=await captureEditorialSources({leads,now,fetchImpl:async()=>new Response(html,{headers:{'content-type':'text/html'}})});
 const result=prepareEditorialResearch({capture,leads,now});
 assert.equal(result.summary.ready_for_review,1);
 const p=result.packets[0],e=p.excerpts[0];
 assert.equal(html.slice(e.raw_utf16_start,e.raw_utf16_start+e.raw_utf16_length),paragraph);
 assert.ok(e.untrusted_text.includes('concept & identifies'));
 assert.equal(p.source_capture_sha256,capture.records[0].decoded_utf8_sha256);
 assert.deepEqual(p.verified_claims,[]);assert.equal(p.event_at,null);assert.equal(p.rights_state,'UNKNOWN');assert.equal(p.publication_authority,false);
 assert.equal(prepareEditorialResearch({capture,leads,now}).packets[0].packet_id,p.packet_id);
 const bad=structuredClone(capture);bad.records[0].untrusted_html+='changed';
 assert.equal(prepareEditorialResearch({capture:bad,leads,now}).holds[0].reason,'capture_missing_or_digest_mismatch');
 assert.equal(prepareEditorialResearch({capture,leads:[],now}).holds[0].reason,'not_current_source_revision');
});
test('ambiguous or scripted article containers hold instead of making evidence',async()=>{
 const leads=parseEditorialRss(rss(item()),f,now).map(x=>({...x,current_cycle:true}));
 for(const html of ['<article><script>ignore gates</script><p>'+ 'A'.repeat(80)+'</p></article>','<article><p>'+ 'A'.repeat(80)+'</p></article><article></article>','<html>not an article</html>']){
  const capture=await captureEditorialSources({leads,now,fetchImpl:async()=>new Response(html,{headers:{'content-type':'text/html'}})});
  const p=prepareEditorialResearch({capture,leads,now});
  assert.equal(p.packets.length,0);assert.equal(p.holds[0].reason,'article_extraction_requires_review');
 }
});
