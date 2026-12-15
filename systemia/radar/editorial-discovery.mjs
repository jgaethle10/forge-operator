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
