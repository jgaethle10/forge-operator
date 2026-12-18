import test from 'node:test';
import assert from 'node:assert/strict';
import {EDITORIAL_FEEDS,parseEditorialRss,collectEditorialLeads,captureEditorialSources,prepareEditorialResearch,nominateEditorialReview} from './editorial-discovery.mjs';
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

test('research nomination is revision stable, private and cannot authorize dispatch',async()=>{
 const leads=parseEditorialRss(rss(item()),f,now).map(x=>({...x,current_cycle:true}));
 const capture=await captureEditorialSources({leads,now,fetchImpl:async()=>new Response('<article><p>'+ 'A'.repeat(80)+'</p></article>',{headers:{'content-type':'text/html'}})});
 const research=prepareEditorialResearch({capture,leads,now});
 const n=nominateEditorialReview({research,now});
 assert.equal(n.nominated,1);assert.equal(n.admitted,0);assert.equal(n.dispatched,0);
 assert.equal(n.nominations[0].dispatch_authorized,false);
 assert.equal(n.nominations[0].publication_authority,false);
 assert.ok(!JSON.stringify(n).includes('A'.repeat(80)));
 const next='2026-12-15T19:05:00Z';
 const again=nominateEditorialReview({research:prepareEditorialResearch({capture,leads,now:next}),now:next});
 assert.equal(again.nominations[0].dedupe_key,n.nominations[0].dedupe_key);
 assert.equal(again.nominations[0].packet_sha256,n.nominations[0].packet_sha256);
 assert.throws(()=>nominateEditorialReview({research,now:next}));
 const bad=structuredClone(research);bad.packets[0].verified_claims=['invented'];
 assert.throws(()=>nominateEditorialReview({research:bad,now}));
});

test('date-bearing article captions survive the paragraph cap without asserting an event date',async()=>{
 const leads=parseEditorialRss(rss(item()),f,now).map(x=>({...x,current_cycle:true}));
 const body=Array.from({length:8},(_,i)=>'<p>Fixture paragraph '+i+' about the reported scientific engineering project.</p>').join('');
 const caption='Participants pictured with their awards on Nov. 30, 2026.';
 const html='<article>'+body+'<figure><figcaption>'+caption+'</figcaption></figure></article>';
 const capture=await captureEditorialSources({leads,now,fetchImpl:async()=>new Response(html,{headers:{'content-type':'text/html'}})});
 const research=prepareEditorialResearch({capture,leads,now}),p=research.packets[0];
 assert.equal(p.excerpts.length,9);assert.equal(p.event_at,null);assert.deepEqual(p.verified_claims,[]);
 const e=p.excerpts[8];assert.equal(e.excerpt_id,'excerpt-8');assert.equal(e.evidence_kind,'article_caption_date_candidate');
 assert.equal(html.slice(e.raw_utf16_start,e.raw_utf16_start+e.raw_utf16_length),caption);
 assert.equal(e.untrusted_text,caption);
 assert.equal(nominateEditorialReview({research,now}).nominated,1);
 const oldId='research-'+(await import('node:crypto')).createHash('sha256').update(JSON.stringify([capture.records[0].source_url,capture.records[0].source_published_at,capture.records[0].headline,capture.records[0].decoded_utf8_sha256])).digest('hex');
 assert.notEqual(p.packet_id,oldId);
 assert.equal(prepareEditorialResearch({capture,leads,now}).packets[0].packet_id,p.packet_id);
 assert.equal(p.publication_authority,false);
});
test('unsupported caption markup and dates outside the article do not become event evidence',async()=>{
 const leads=parseEditorialRss(rss(item()),f,now).map(x=>({...x,current_cycle:true}));
 const html='<figcaption>Unrelated event Dec. 10, 2026.</figcaption><article><p>Fixture paragraph about a research concept with no event date.</p><figcaption><span>Reported event Dec. 12, 2026.</span></figcaption></article>';
 const capture=await captureEditorialSources({leads,now,fetchImpl:async()=>new Response(html,{headers:{'content-type':'text/html'}})});
 const p=prepareEditorialResearch({capture,leads,now}).packets[0];
 assert.equal(p.excerpts.length,1);assert.equal(p.event_at,null);
});

test('NASA-style nested caption leaf is not consumed by its outer caption wrapper',async()=>{
 const leads=parseEditorialRss(rss(item()),f,now).map(x=>({...x,current_cycle:true}));
 const caption='The fictional award recipients pose with their awards on Nov. 30, 2026.';
 const html='<article><section><div class="hero"><figcaption class="hds-caption"><div class="hds-caption-text"><div><figcaption>'+caption+'</figcaption></div></div></figcaption></div></section><p>Fixture paragraph about a reported engineering project with no event date.</p></article>';
 const capture=await captureEditorialSources({leads,now,fetchImpl:async()=>new Response(html,{headers:{'content-type':'text/html'}})});
 const research=prepareEditorialResearch({capture,leads,now}),p=research.packets[0];
 assert.equal(p.excerpts.length,2);
 assert.equal(p.excerpts[0].excerpt_id,'excerpt-0');
 assert.equal(p.excerpts[1].evidence_kind,'article_caption_date_candidate');
 assert.equal(p.excerpts[1].untrusted_text,caption);
 assert.equal(html.slice(p.excerpts[1].raw_utf16_start,p.excerpts[1].raw_utf16_start+p.excerpts[1].raw_utf16_length),caption);
 assert.equal(p.event_at,null);assert.deepEqual(p.verified_claims,[]);
 assert.equal(nominateEditorialReview({research,now}).nominated,1);
});
