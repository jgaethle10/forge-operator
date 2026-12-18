import {createHash} from 'node:crypto';
// Editorial discovery only. Fixed public endpoints, bounded RSS subset.
// Feed headlines are leads, not verified event claims or media rights.
export const EDITORIAL_FEEDS=Object.freeze([
 Object.freeze({id:'nasa-releases',url:'https://www.nasa.gov/news-release/feed/',hosts:['www.nasa.gov','science.nasa.gov'],beat:'science-space'}),
 Object.freeze({id:'nasa-apod',url:'https://science.nasa.gov/feed/apod-rss/',hosts:['science.nasa.gov','apod.nasa.gov'],beat:'education-astronomy'})
]);
const MAX=1024*1024;
function decode(s){
 const raw=s.trim().replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/,'$1');
 return raw.replace(/&(amp|lt|gt|quot|apos|#\d{1,7}|#x[0-9a-fA-F]{1,6});/g,(m,k)=>{
  const named={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};
  if(k in named)return named[k];
  const n=k.startsWith('#x')?parseInt(k.slice(2),16):Number(k.slice(1));
  return n>31&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):' ';
 }).replace(/[\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').trim();
}
function field(item,name){
 const re=new RegExp('<'+name+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+name+'\\s*>','gi');
 const matches=[...item.matchAll(re)];
 if(matches.length!==1)return null;
 return decode(matches[0][1]);
}
export function parseEditorialRss(xml,feed,now){
 if(typeof xml!=='string'||xml.length>MAX||/<!DOCTYPE|<!ENTITY/i.test(xml)||
   !/<rss(?:\s|>)/i.test(xml)||!/<\/rss\s*>/i.test(xml)||!/<channel(?:\s|>)/i.test(xml))
  throw Error('unsupported_or_unsafe_rss');
 const at=Date.parse(now);if(!Number.isFinite(at))throw Error('invalid_clock');
 const rows=[],seen=new Set();
 for(const m of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item\s*>/gi)){
  const title=field(m[1],'title'),link=field(m[1],'link'),date=field(m[1],'pubDate');
  if(!title||title.length>250||/[<>]/.test(title)||!link||!date)continue;
  // Require a timezone, not a guessed local timestamp.
  if(!/(?:GMT|UTC|[+-]\d{4})$/i.test(date))continue;
  const time=Date.parse(date);if(!Number.isFinite(time)||time>at||at-time>72*3600000)continue;
  let url;try{url=new URL(link);}catch{continue;}
  if(url.protocol!=='https:'||url.username||url.password||url.port||!feed.hosts.includes(url.hostname))continue;
  url.hash='';url.search='';const canonical=url.href;
  if(seen.has(canonical))continue;seen.add(canonical);
  rows.push({source_url:canonical,source_feed:feed.id,beat:feed.beat,headline:title,
   source_published_at:new Date(time).toISOString(),event_at:null,truth_state:'REPORTED',
   stage:'DISCOVERED_REQUIRES_ARTICLE_REVIEW',rights_state:'UNKNOWN',publication_authority:false});
  if(rows.length>=30)break;
 }
 if(/<item(?:\s|>)/i.test(xml)&&!/<\/item\s*>/i.test(xml))throw Error('truncated_rss');
 return rows;
}
async function readBounded(response){
 if(!response.body?.getReader)throw Error('stream_required');
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,out='';
 try{while(true){const {done,value}=await reader.read();if(done)break;
  size+=value.byteLength;if(size>MAX)throw Error('feed_too_large');
  out+=decoder.decode(value,{stream:true});
 }return out+decoder.decode();}finally{await reader.cancel().catch(()=>{});}
}
export async function collectEditorialLeads({fetchImpl=globalThis.fetch,now=new Date().toISOString()}={}){
 const receipts=[],rows=new Map();
 for(const feed of EDITORIAL_FEEDS){
  try{
   const r=await fetchImpl(feed.url,{redirect:'error',signal:AbortSignal.timeout(12000),headers:{accept:'application/rss+xml, application/xml, text/xml','user-agent':'Evercraft-Systemia-Radar/1.0'}});
   if(!r.ok)throw Error('feed_http_'+r.status);
   const leads=parseEditorialRss(await readBounded(r),feed,now);
   for(const lead of leads)if(!rows.has(lead.source_url))rows.set(lead.source_url,lead);
   receipts.push({source:feed.id,status:'pass',lead_count:leads.length});
  }catch{receipts.push({source:feed.id,status:'failed',lead_count:null});}
 }
 return {schema:'evercraft.gravity.editorial-discovery.v1',observed_at:now,leads:[...rows.values()],receipts,publication_authority:false};
}


// Private source capture only: article HTML is untrusted evidence, never a prompt,
// renderable asset, verified claim, or publication grant. Bounded by count and bytes.
export async function captureEditorialSources({leads=[],previous=null,fetchImpl=globalThis.fetch,now}={}){
 const at=Date.parse(now);
 if(!Number.isFinite(at))throw Error('invalid_clock');
 if(previous!==null&&(previous.schema!=='evercraft.gravity.source-capture.v1'||!Array.isArray(previous.records)||previous.records.length>24))throw Error('invalid_capture_state');
 const fresh=x=>Number.isFinite(Date.parse(x.source_published_at))&&Date.parse(x.source_published_at)<=at&&at-Date.parse(x.source_published_at)<=72*3600000;
 const records=new Map((previous?.records||[]).filter(fresh).map(x=>[x.source_url,x]));
 let attempted=0,captured=0,failed=0,held=0;
 const eligible=leads.filter(x=>x.current_cycle===true&&fresh(x)).sort((a,b)=>Date.parse(a.source_published_at)-Date.parse(b.source_published_at)||a.source_url.localeCompare(b.source_url));
 for(const lead of eligible){
  if(attempted>=3)break;
  const feed=EDITORIAL_FEEDS.find(x=>x.id===lead.source_feed);
  let url;try{url=new URL(lead.source_url);}catch{held++;continue;}
  if(!feed||url.protocol!=='https:'||url.username||url.password||url.port||url.search||url.hash||!feed.hosts.includes(url.hostname)||url.href!==lead.source_url){held++;continue;}
  const prior=records.get(url.href);
  const same=prior?.source_published_at===lead.source_published_at&&prior?.headline===lead.headline;
  if(same&&prior.status==='captured_unreviewed')continue;
  if(same&&at-Date.parse(prior.attempted_at)<30*60000)continue;
  if(!prior&&records.size>=24){held++;continue;}
  attempted++;
  const row={source_url:url.href,source_feed:feed.id,source_published_at:lead.source_published_at,headline:lead.headline,attempted_at:now,
   status:'capture_failed',truth_state:'REPORTED',rights_state:'UNKNOWN',publication_authority:false};
  try{
   const response=await fetchImpl(url.href,{redirect:'error',signal:AbortSignal.timeout(12000),headers:{accept:'text/html, application/xhtml+xml','user-agent':'Evercraft-Systemia-Radar/1.0'}});
   if(!response.ok||!/^\s*(?:text\/html|application\/xhtml\+xml)(?:\s*;|\s*$)/i.test(response.headers.get('content-type')||''))throw Error('article_response_not_admitted');
   const html=await readBounded(response);
   if(!html.trim()||Buffer.byteLength(html)>MAX)throw Error('article_body_not_admitted');
   records.set(url.href,{...row,status:'captured_unreviewed',decoded_utf8_sha256:createHash('sha256').update(html,'utf8').digest('hex'),decoded_utf8_bytes:Buffer.byteLength(html),untrusted_html:html,
    next_action:'independent_article_claim_review_and_rights_check'});
   captured++;
  }catch{
   records.set(url.href,{...row,next_action:'retry_source_capture_after_backoff'});failed++;
  }
 }
 return {schema:'evercraft.gravity.source-capture.v1',observed_at:now,records:[...records.values()],
  summary:{attempted,captured,failed,held,retained:records.size,publication_authority:false},publication_authority:false};
}


// Prepare inert evidence for an independent researcher. Never execute HTML,
// issue instructions from its text, assert event facts, or grant reuse rights.
export function prepareEditorialResearch({capture,leads=[],now}={}){
 const at=Date.parse(now);
 if(!Number.isFinite(at)||capture?.schema!=='evercraft.gravity.source-capture.v1'||!Array.isArray(capture.records)||capture.records.length>24)throw Error('research_input_invalid');
 const current=new Map(leads.filter(x=>x.current_cycle===true).map(x=>[x.source_url,x]));
 const packets=[],holds=[];
 for(const row of capture.records){
  const lead=current.get(row.source_url);
  const published=Date.parse(row.source_published_at);
  if(!lead||lead.headline!==row.headline||lead.source_published_at!==row.source_published_at||!Number.isFinite(published)||published>at||at-published>72*3600000){holds.push({source_url:row.source_url,reason:'not_current_source_revision'});continue;}
  const html=row.untrusted_html;
  if(row.status!=='captured_unreviewed'||typeof html!=='string'||Buffer.byteLength(html)>MAX||Buffer.byteLength(html)!==row.decoded_utf8_bytes||createHash('sha256').update(html,'utf8').digest('hex')!==row.decoded_utf8_sha256){holds.push({source_url:row.source_url,reason:'capture_missing_or_digest_mismatch'});continue;}
  // Conservative subset: one article element, plain paragraphs only.
  // Nested markup, scripts, styles, comments and ambiguous containers are
  // deliberately not parsed as article evidence. This is not an HTML sanitizer.
  const articles=[...html.matchAll(/<article(?:\s[^>]*)?>([\s\S]*?)<\/article\s*>/gi)];
  if(articles.length!==1||/<(?:article|script|style|template|noscript|iframe)\b|<!--/i.test(articles[0][1])){holds.push({source_url:row.source_url,reason:'article_extraction_requires_review'});continue;}
  const excerpts=[];
  for(const m of articles[0][1].matchAll(/<p(?:\s[^>]*)?>([^<>]{40,2000})<\/p\s*>/gi)){
   const text=decode(m[1]);
   if(text.length<40||text.length>2000||/[<>]/.test(text))continue;
   const start=articles[0].index+articles[0][0].indexOf('>')+1+m.index+m[0].indexOf('>')+1;
   excerpts.push({excerpt_id:'excerpt-'+excerpts.length,untrusted_text:text,raw_utf16_start:start,raw_utf16_length:m[1].length});
   if(excerpts.length>=8)break;
  }
  if(!excerpts.length){holds.push({source_url:row.source_url,reason:'no_plain_article_paragraphs'});continue;}
  // Preserve the original paragraph IDs. Admit at most two additional
  // article-local figcaptions with date-like text; do not infer event dates.
  // This narrow subset deliberately holds unsupported markup for manual review.
  // Match plain-text leaves directly: an outer wrapper must not consume
  // an inner caption before it can be examined (observed on NASA Johnson).
  const captions=[];
  for(const m of articles[0][1].matchAll(/<figcaption(?:\s[^>]*)?>([^<>]{1,4000})<\/figcaption\s*>/gi)){
   const raw=m[1];
   if(/<[^>]*>/.test(raw))continue;
   const text=decode(raw);
   if(text.length<20||text.length>2000||/[<>]/.test(text)||
      !/\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{1,2},?\s+\d{4}\b|\b\d{4}-\d{2}-\d{2}\b/i.test(text))continue;
   const start=articles[0].index+articles[0][0].indexOf('>')+1+m.index+m[0].indexOf('>')+1;
   if(excerpts.some(e=>e.raw_utf16_start>=start&&e.raw_utf16_start<start+raw.length))continue;
   captions.push({excerpt_id:'excerpt-'+(excerpts.length+captions.length),untrusted_text:text,raw_utf16_start:start,raw_utf16_length:raw.length,evidence_kind:'article_caption_date_candidate'});
   if(captions.length>=2)break;
  }
  excerpts.push(...captions);
  // An extraction revision must not alias an earlier signed goal. No change
  // to identities for captures without newly admitted caption evidence.
  const identity=[row.source_url,row.source_published_at,row.headline,row.decoded_utf8_sha256];
  if(captions.length)identity.push('caption-evidence-v1',captions);
  const packet_id='research-'+createHash('sha256').update(JSON.stringify(identity)).digest('hex');
  packets.push({packet_id,source_url:row.source_url,source_published_at:row.source_published_at,source_capture_sha256:row.decoded_utf8_sha256,source_capture_at:row.attempted_at,
   stage:'AWAITING_INDEPENDENT_CLAIM_REVIEW',truth_state:'REPORTED',event_at:null,excerpts,verified_claims:[],rights_state:'UNKNOWN',
   required_review:['confirm_article_identity_and_event_date','check_exact_claims_against_source_and_independent_evidence','record_uncertainty','confirm_media_rights','select_current_approved_destination'],
   publication_authority:false});
 }
 return {schema:'evercraft.gravity.research-packets.v1',observed_at:now,packets,holds,summary:{ready_for_review:packets.length,held:holds.length,verified_claims:0,publication_authority:false},publication_authority:false};
}


// Nominate work for the existing Systemia goal authority, never dispatch it.
// Stable identity is derived from the immutable research revision, not a tick.
export function nominateEditorialReview({research,now}={}){
 const at=Date.parse(now);
 if(!Number.isFinite(at)||research?.schema!=='evercraft.gravity.research-packets.v1'||
    research.observed_at!==now||research.publication_authority!==false||
    !Array.isArray(research.packets)||research.packets.length>24||
    research.summary?.ready_for_review!==research.packets.length)throw Error('research_nomination_input_invalid');
 const rows=[],seen=new Set();
 for(const p of research.packets){
  if(!/^research-[a-f0-9]{64}$/.test(p.packet_id||'')||seen.has(p.packet_id)||
     !/^[a-f0-9]{64}$/.test(p.source_capture_sha256||'')||
     p.stage!=='AWAITING_INDEPENDENT_CLAIM_REVIEW'||p.truth_state!=='REPORTED'||
     p.publication_authority!==false||p.rights_state!=='UNKNOWN'||p.event_at!==null||
     !Array.isArray(p.verified_claims)||p.verified_claims.length!==0||
     !Array.isArray(p.excerpts)||p.excerpts.length<1||p.excerpts.length>10)throw Error('research_packet_not_admitted');
  seen.add(p.packet_id);
  const published=Date.parse(p.source_published_at),captured=Date.parse(p.source_capture_at);
  if(!Number.isFinite(published)||!Number.isFinite(captured)||published>at||captured>at||
     at-published>72*3600000||captured<published)continue;
  const mission='gravity-'+p.packet_id;
  rows.push({mission_key:mission,goal_key:mission,work_key:'independent-claim-review',
   dedupe_key:mission+':independent-claim-review',
   packet_id:p.packet_id,packet_sha256:createHash('sha256').update(JSON.stringify(p)).digest('hex'),
   source_capture_sha256:p.source_capture_sha256,source_published_at:p.source_published_at,
   requested_lane:'towi-systemia-research',status:'NOMINATED_REQUIRES_ADMISSION',
   required_result:'independently reviewed exact claims, evidence references, contradictions, event date and explicit uncertainty',
   dispatch_authorized:false,publication_authority:false});
 }
 return {schema:'evercraft.gravity.review-nominations.v1',observed_at:now,nominations:rows,
  nominated:rows.length,admitted:0,dispatched:0,publication_authority:false};
}
