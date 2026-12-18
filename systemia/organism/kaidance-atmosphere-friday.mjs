// Owned Friday atmospheric science discovery; no separate timer or publishing authority.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const ROOT=path.resolve(fileURLToPath(new URL('../../',import.meta.url)));
export const LANE='atmosphere-001:friday-research';
const FIRST='2026-12-11'; // Dec 4 manual edition already recorded on #2705.
const ZONE='America/Los_Angeles';
const MAX_BYTES=2_000_000;
const sha=s=>'sha256:'+createHash('sha256').update(s).digest('hex');
const day=(s,n)=>{const d=new Date(s+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
export function fridayWindow(now=new Date()){
 const t=new Date(now);if(!Number.isFinite(t.getTime()))throw Error('invalid_clock');
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(t).map(x=>[x.type,x.value]));
 const today=p.year+'-'+p.month+'-'+p.day;
 const weekday=new Date(today+'T12:00:00Z').getUTCDay();
 let friday=day(today,-((weekday+2)%7));
 if(weekday===5&&Number(p.hour)<8)friday=day(friday,-7);
 return {edition:friday,start:day(friday,-6),end:friday,due:friday>=FIRST,next_friday:day(friday,7)};
}
const clean=s=>String(s??'').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/\s+/g,' ').trim().slice(0,500);
function exactDay(parts){
 if(!Array.isArray(parts)||parts.length!==3||parts.some(x=>!Number.isInteger(x)))return null;
 const s=parts.map((v,i)=>String(v).padStart(i?2:4,'0')).join('-');
 const d=new Date(s+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s?s:null;
}
const inWindow=(d,w)=>d&&d>=w.start&&d<=w.end;
const topics=/atmospher|weather|cloud|storm|precipitation|rainfall|snow|aerosol|hurricane|cyclone|tornado|heat wave|heatwave|wind|monsoon|jet stream|lightning|climate|ocean|polar|arctic|drought|flood|aurora/i;
export function crossrefRows(doc,w){
 if(!Array.isArray(doc?.message?.items))throw Error('crossref_shape_invalid');
 return doc.message.items.slice(0,30).flatMap(x=>{
  const doi=String(x.DOI||'').toLowerCase();const title=clean(x.title?.[0]);
  const date=exactDay(x['published-online']?.['date-parts']?.[0]??x.published?.['date-parts']?.[0]);
  if(!/^10\.\d{4,9}\/[a-z0-9._;()/:+\-]+$/i.test(doi)||!title||!inWindow(date,w)||!topics.test(title))return [];
  return [{key:doi,title,source_url:'https://doi.org/'+doi,publication_date:date,source_type:x.type==='posted-content'?'preprint_or_posted_content':'scholarly_metadata',peer_review_status:'not_independently_verified',authors:(x.author||[]).slice(0,10).map(a=>clean([a.given,a.family,a.name].filter(Boolean).join(' '))),journal:clean(x['container-title']?.[0])}];
 });
}
export function rssRows(xml,w,host){
 if(!/<rss(?:\s|>)/i.test(xml)||!/<channel(?:\s|>)/i.test(xml)||/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('rss_shape_invalid');
 const items=[...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)].slice(0,40);
 if(!items.length)throw Error('rss_empty_or_unsupported');
 return items.flatMap(([,item])=>{
  const get=tag=>clean(item.match(new RegExp('<'+tag+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+tag+'>','i'))?.[1]);
  const title=get('title'),date=new Date(get('pubDate'));let u;
  try{u=new URL(get('link'))}catch{return []}
  if(u.protocol!=='https:'||u.hostname!==host||u.username||u.password||u.port||!title||!Number.isFinite(date.getTime()))return [];
  const published=date.toISOString().slice(0,10);if(!inWindow(published,w)||!topics.test(title+' '+get('description')))return [];
  u.hash='';return [{key:u.href,title,source_url:u.href,publication_date:published,source_type:'official_agency_feed',peer_review_status:'not_applicable_or_unverified'}];
 });
}
export function discoverySources(w){
 const cross=new URL('https://api.crossref.org/works');
 cross.search=new URLSearchParams({'query.bibliographic':'atmospheric science meteorology','filter':'from-pub-date:'+w.start+',until-pub-date:'+w.end,'rows':'30','select':'DOI,title,author,published,published-online,type,container-title'}).toString();
 return [
  {key:'crossref',url:cross.href,parse:b=>crossrefRows(JSON.parse(b),w)},
  {key:'nasa_earth_observatory',url:'https://science.nasa.gov/feed/earth-observatory/image-of-the-day',parse:b=>rssRows(b,w,'science.nasa.gov')},
  // Published by NASA's Earth Observatory RSS directory; payload qualification remains runtime evidence.
  {key:'nasa_natural_events',url:'https://science.nasa.gov/feed/earth-observatory/natural-events',parse:b=>rssRows(b,w,'science.nasa.gov')},
  {key:'noaa_research',url:'https://www.noaa.gov/taxonomy/term/55/feed',parse:b=>rssRows(b,w,'www.noaa.gov')}
 ];
}
async function boundedRead(fetchImpl,url){
 const response=await fetchImpl(url,{signal:AbortSignal.timeout(7000),redirect:'error',headers:{'User-Agent':'Evercraft-Journal-Research/1.0','Accept':'application/json, application/rss+xml, application/xml, text/xml'}});
 if(!response.ok||!response.body)throw Error('source_http_failure');
 const reader=response.body.getReader(),chunks=[];let bytes=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>MAX_BYTES)throw Error('source_size_limit');chunks.push(Buffer.from(value))}}
 finally{await reader.cancel().catch(()=>{});}
 return Buffer.concat(chunks).toString('utf8');
}
function privateDir(dir){
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const st=fs.lstatSync(dir);if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o077))throw Error('private_directory_required');
}
function read(file){
 if(!fs.existsSync(file))return null;
 const st=fs.lstatSync(file);if(!st.isFile()||st.isSymbolicLink()||(st.mode&0o077)||st.size>2_000_000)throw Error('unsafe_receipt');
 return JSON.parse(fs.readFileSync(file,'utf8'));
}
function write(file,obj){
 const tmp=file+'.'+randomBytes(8).toString('hex')+'.tmp';
 try{fs.writeFileSync(tmp,JSON.stringify(obj,null,2)+'\n',{mode:0o600,flag:'wx'});fs.renameSync(tmp,file)}
 finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
}
async function discoverEdition({companyOutDir,now,fetchImpl,w}){
 const company=path.resolve(companyOutDir),dir=path.join(path.dirname(company),'kaidance-atmosphere-friday');
 if(company===dir||dir===ROOT||dir.startsWith(ROOT+path.sep))throw Error('owned_private_output_required');
 privateDir(dir);const editionDir=path.join(dir,w.edition);privateDir(editionDir);
 const packetFile=path.join(editionDir,'discovery.json'),attemptFile=path.join(editionDir,'attempt.json'),lock=path.join(editionDir,'lease');
 const existing=read(packetFile);if(existing)return existing.schema==='evercraft.journal.atmosphere-discovery.v1'&&existing.edition===w.edition&&Array.isArray(existing.candidates)?{status:'discovery_already_recorded',edition:w.edition,candidates:existing.candidates.length,source_coverage:existing.source_coverage,receipt_sha256:sha(JSON.stringify(existing)),publication_authorized:false,journal_delivery_verified:false}:{status:'invalid_existing_receipt',publication_authorized:false};
 let fd;try{fd=fs.openSync(lock,'wx',0o600)}catch(e){if(e.code==='EEXIST')return {status:'lease_held',publication_authorized:false};throw e}
 try{
  const existing=read(packetFile);if(existing)return existing.schema==='evercraft.journal.atmosphere-discovery.v1'&&existing.edition===w.edition&&Array.isArray(existing.candidates)?{status:'discovery_already_recorded',edition:w.edition,candidates:existing.candidates.length,source_coverage:existing.source_coverage,receipt_sha256:sha(JSON.stringify(existing)),publication_authorized:false,journal_delivery_verified:false}:{status:'invalid_existing_receipt',publication_authorized:false};
  const prior=read(attemptFile),at=new Date(now).toISOString(),attempt=Number(prior?.attempt||0)+1;
  if(attempt>3||prior&&Date.parse(at)-Date.parse(prior.at)<3600000)return {status:'retry_held',edition:w.edition,publication_authorized:false};
  write(attemptFile,{at,attempt,status:'started'});
  const receipts=[],unique=new Map();
  for(const source of discoverySources(w)){
   try{
    const body=await boundedRead(fetchImpl,source.url),rows=source.parse(body);
    receipts.push({key:source.key,url:source.url,retrieved_at:at,body_sha256:sha(body),status:'read',eligible_count:rows.length});
    for(const row of rows){
     const prior=unique.get(row.key);
     if(prior){if(!prior.discovery_sources.includes(source.key))prior.discovery_sources.push(source.key);continue;}
     unique.set(row.key,{...row,discovery_source:source.key,discovery_sources:[source.key],source_content_reviewed:false,story_angle:null,key_findings:null,observations:null,models:null,uncertainty:null});
    }
   }catch{receipts.push({key:source.key,url:source.url,status:'held_source_failure'});}
  }
  if(!receipts.some(r=>r.status==='read')){write(attemptFile,{at,attempt,status:'all_sources_held',receipts});return {status:'all_sources_held',edition:w.edition,publication_authorized:false}}
  const candidates=[...unique.values()].sort((a,b)=>b.publication_date.localeCompare(a.publication_date)||a.key.localeCompare(b.key));
  const packet={schema:'evercraft.journal.atmosphere-discovery.v1',lane:LANE,edition:w.edition,idempotency_key:LANE+':'+w.edition,window:w,retrieved_at:at,source_receipts:receipts,source_coverage:receipts.every(r=>r.status==='read')?'bounded_sources_read':'partial',candidates,editorial_shortlist_completed:false,journal_delivery_verified:false,publication_authorized:false,required_next_action:'Systemia-admitted Weather Desk reviewer: read primary sources, rank 3-7, verify findings and story angles, separate observations/models/uncertainty, complete Journal claim preflight and private intake. Scan additional agencies, analyses and missed weeks if needed.'};
  write(packetFile,packet);write(attemptFile,{at,attempt,status:'discovery_recorded'});
  return {status:'discovery_recorded',edition:w.edition,candidates:candidates.length,source_coverage:packet.source_coverage,receipt_sha256:sha(JSON.stringify(packet)),publication_authorized:false,journal_delivery_verified:false};
 }finally{fs.closeSync(fd);fs.unlinkSync(lock)}
}

 // Reconcile old editions before they vanish behind the current Friday. A
 // discovery packet is NOT a reviewed shortlist or a Journal delivery receipt.
 export function editionBacklog(now=new Date()){
  const w=fridayWindow(now),dates=[];
  if(w.due)for(let d=w.edition;d>=FIRST&&dates.length<104;d=day(d,-7))dates.push(d);
  return {dates,next_friday:w.due?w.next_friday:FIRST,older_editions_need_reconciliation:dates.length===104&&day(dates.at(-1),-7)>=FIRST};
 }
 function validDiscovery(p,d){
  return p?.schema==='evercraft.journal.atmosphere-discovery.v1'&&p.lane===LANE&&p.edition===d&&
   p.idempotency_key===LANE+':'+d&&Array.isArray(p.candidates)&&Array.isArray(p.source_receipts)&&
   p.source_receipts.some(r=>r.status==='read')&&p.publication_authorized===false;
 }
 export async function runFridayAtmosphere({enabled=false,githubActions=false,companyOutDir,now=new Date(),fetchImpl=globalThis.fetch}={}){
  if(githubActions)return {status:'ci_inert',publication_authorized:false,editions:[]};
  const backlog=editionBacklog(now),base={next_friday:backlog.next_friday,older_editions_need_reconciliation:backlog.older_editions_need_reconciliation,publication_authorized:false,journal_delivery_verified:false};
  if(!backlog.dates.length)return {...base,status:'not_due',editions:[]};
  if(!enabled)return {...base,status:'not_admitted',editions:backlog.dates.map(edition=>({edition,status:'activation_required'}))};
  const company=path.resolve(companyOutDir),dir=path.join(path.dirname(company),'kaidance-atmosphere-friday');
  if(company===dir||dir===ROOT||dir.startsWith(ROOT+path.sep))throw Error('owned_private_output_required');
  privateDir(dir);
  const scan=()=>{
   return backlog.dates.map(edition=>{
    const folder=path.join(dir,edition);
    try{
     if(!fs.existsSync(folder))return {edition,status:'discovery_missing'};
     privateDir(folder);
     const p=read(path.join(folder,'discovery.json'));
     if(p)return validDiscovery(p,edition)?{edition,status:'editorial_delivery_unverified',receipt_sha256:sha(JSON.stringify(p)),candidates:p.candidates.length,source_coverage:p.source_coverage}:{edition,status:'invalid_existing_receipt'};
     if(fs.existsSync(path.join(folder,'lease')))return {edition,status:'lease_held'};
     const a=read(path.join(folder,'attempt.json'));
     if(a&&(!Number.isInteger(a.attempt)||a.attempt<1||!Number.isFinite(Date.parse(a.at))||Date.parse(a.at)>+new Date(now)))return {edition,status:'invalid_attempt_receipt'};
     if(a?.attempt>=3)return {edition,status:'retry_exhausted'};
     if(a&&+new Date(now)-Date.parse(a.at)<3600000)return {edition,status:'retry_wait'};
     return {edition,status:'discovery_missing'};
    }catch{return {edition,status:'private_receipt_hold'};}
   });
  };
  // At most one edition per invocation, newest first; exhausted older weeks
  // remain visible rather than blocking future issues.
  let editions=scan();const target=editions.find(e=>e.status==='discovery_missing');
  let attempt=null;
  if(target){
   const d=target.edition,w={edition:d,start:day(d,-6),end:d,due:true,next_friday:day(d,7)};
   attempt=await discoverEdition({companyOutDir,now,fetchImpl,w});
   editions=scan();
  }
  return {...base,status:attempt?.status||'reconciled',attempt,editions};
 }
 export function atmosphereReviewCandidates(report){
  if(!Array.isArray(report?.editions)||report.publication_authorized!==false)return [];
  const out=[];
  for(const row of report.editions.slice(0,104)){
   if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(row.edition||''))continue;
   const editorial=row.status==='editorial_delivery_unverified'&&/^sha256:[a-f0-9]{64}$/.test(row.receipt_sha256||'');
   const hold=['activation_required','discovery_missing','lease_held','retry_exhausted','invalid_existing_receipt','invalid_attempt_receipt','private_receipt_hold','retry_wait'].includes(row.status);
   if(!editorial&&!hold)continue;
   out.push({work_key:LANE+':'+row.edition,lane_key:'atmosphere-001',priority:editorial?3:2,
    action:editorial?'complete_friday_scientific_review_and_verify_journal_delivery':'reconcile_friday_atmosphere_missing_or_held_edition',
    edition:row.edition,source_state:row.status,evidence_ref:editorial?row.receipt_sha256:'source:github:issue:2705',
    authority:'systemia_operator_review_required',execution_authorized:false,dispatch_authorized:false,publication_authorized:false});
  }
  return out;
 }
