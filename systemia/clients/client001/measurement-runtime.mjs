// Client001 first-party measurement adapter: NOT WIRED TO ANY PUBLIC ROUTE.
// Explicit opt-in required by the operator, with an approved hostname,
// client-specific notice, retention review and domain/hosting authority.
// Aggregates counters only. No IPs, user agents, paths, refs, identities or cookies.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {normalizeGrowthRow,summarizeGrowth} from './growth-ledger.mjs';
import {knownCampaignSource,campaignSourceMap} from './campaign-codes.mjs';

const SOURCES=new Set(['direct','unknown','evercraft_social','client_social','search','referral','offline','other']);
const STAGES=new Set(['page_visit','cta_intent']);
const SAFE=/^[a-z0-9][a-z0-9_-]{0,39}$/;
const MONTH=/^\d{4}-(0[1-9]|1[0-2])$/;
const DAY=/^\d{4}-\d{2}-\d{2}$/;

const HOST=/^[a-z0-9](?:[a-z0-9.-]{1,251}[a-z0-9])?$/;
const err=message=>{throw Error(message)};
const validDay=d=>DAY.test(d)&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
function hostName(value){
 const host=String(value||'').toLowerCase();
 if(!HOST.test(host)||!host.includes('.')||host.includes('..')||host.includes('*')||
  host.includes('/')||host.includes('@')||host.includes(':'))err('invalid_exact_host');
 return host;
}
function campaignSpec(source,campaign){
 if(!SOURCES.has(source)||typeof campaign!=='string'||!SAFE.test(campaign))
  err('invalid_campaign_spec');
 return {source,campaign};
}
// A generated link alone records NO visits, calls, leads, sales or commissions.
export function draftCampaignLink({baseUrl,approvedHost,source,campaign,medium='organic_social'}){
 const host=hostName(approvedHost);
 if(typeof baseUrl!=='string')err('invalid_base_url');
 const url=new URL(baseUrl);
 if(url.protocol!=='https:'||url.host.toLowerCase()!==host||
  url.username||url.password||url.hash)err('unapproved_destination');
 campaignSpec(source,campaign);
 if(!SAFE.test(medium))err('invalid_medium');
 if([...url.searchParams.keys()].some(k=>k.startsWith('utm_')))
  err('preexisting_utm_values');
 url.searchParams.set('utm_source',source);
 url.searchParams.set('utm_medium',medium);
 url.searchParams.set('utm_campaign',campaign);
 // Optional fixed, nonpersonal token carries through only to the customer's
 // own prepared email, with no beacon or Evercraft inbox access. The browser
 // cannot prove that any mail was sent, received or converted.
 const eligible=Object.hasOwn(campaignSourceMap,campaign);
 if(eligible&&!knownCampaignSource(source,campaign))
  err('campaign_source_mismatch');
 if(eligible)url.searchParams.set('otg_source',campaign);
 const reference=eligible?'OTG-'+campaign.toUpperCase():null;
 return {state:'DRAFT_DO_NOT_PUBLISH',url:url.toString(),
  prepared_email_reference:reference,
  prepared_email_reference_is_not_a_sent_inquiry:true,
  source_asserted_not_proven:true,customer_action_observed:false};
}
export function validateBeacon(value,approvedCampaigns=[]){
 if(!value||typeof value!=='object'||Array.isArray(value))err('invalid_beacon');
 const keys=Object.keys(value).sort();
 if(keys.join(',')!=='campaign,source,stage')err('unexpected_beacon_fields');
 if(!STAGES.has(value.stage))err('only_web_intents_allowed');
 const {source,campaign}=campaignSpec(value.source,value.campaign);
 const permitted=(source==='unknown'&&campaign==='none')||
  (source==='direct'&&campaign==='none')||
  approvedCampaigns.some(x=>x.source===source&&x.campaign===campaign);
 if(!permitted)err('unapproved_campaign_tag');
 return {stage:value.stage,source,campaign};
}
function stateFolder(root,{create=false}={}){
 if(typeof root!=='string'||!path.isAbsolute(root)||root==='/'||root.includes('\0'))
  err('private_state_dir_required');
 if(create)fs.mkdirSync(root,{recursive:true,mode:0o700});
 if(!fs.existsSync(root))return false;
 const st=fs.lstatSync(root);
 if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o077)!==0)
  err('private_state_directory_not_secure');
 return true;
}
function dayFilename(day){if(!validDay(day))err('invalid_day');return 'aggregate-'+day+'.json'}
function readCounts(root,day){
 const file=path.join(root,dayFilename(day));
 if(!fs.existsSync(file))return {};
 const st=fs.lstatSync(file);
 if(!st.isFile()||st.isSymbolicLink()||st.size>256000||(st.mode&0o077)!==0)
  err('unsafe_private_aggregate');
 const data=JSON.parse(fs.readFileSync(file,'utf8'));
 if(data.schema!=='evercraft.client001.daily-counters.v1'||data.day!==day||
  !data.counts||typeof data.counts!=='object'||Array.isArray(data.counts))
  err('invalid_private_aggregate');
 for(const [key,n] of Object.entries(data.counts)){
  const parts=key.split(':');
  if(parts.length!==3||!STAGES.has(parts[2])||!SOURCES.has(parts[0])||
    !SAFE.test(parts[1])||!Number.isSafeInteger(n)||n<0)
   err('unsafe_private_counter');
 }
 return data.counts;
}
function writeCounts(root,day,counts){
 const file=path.join(root,dayFilename(day));
 const temp=path.join(root,'.aggregate-'+crypto.randomBytes(8).toString('hex')+'.tmp');
 try{
  fs.writeFileSync(temp,JSON.stringify({schema:'evercraft.client001.daily-counters.v1',
   day,counts})+'\n',{mode:0o600,flag:'wx'});
  fs.renameSync(temp,file);
 }finally{if(fs.existsSync(temp))fs.unlinkSync(temp)}
}
// Prune only our own dated files. No timer, no other files touched.
export function pruneAggregates(root,today,days=31){
 if(!stateFolder(root))return 0;
 if(!validDay(today)||!Number.isSafeInteger(days)||days<7||days>365)
  err('invalid_retention_rule');
 let removed=0;
 const cutoff=Date.parse(today+'T00:00:00Z')-days*86400000;
 for(const entry of fs.readdirSync(root)){
  const match=/^aggregate-(\d{4}-\d{2}-\d{2})\.json$/.exec(entry);
  if(!match||!validDay(match[1]))continue;
  if(Date.parse(match[1]+'T00:00:00Z')>=cutoff)continue;
  const file=path.join(root,entry),st=fs.lstatSync(file);
  if(!st.isFile()||st.isSymbolicLink())err('unsafe_prune_target');
  fs.unlinkSync(file);removed++;
 }
 return removed;
}
function respond(res,status){
 res.writeHead(status,{'Cache-Control':'no-store','Content-Length':'0',
  'X-Content-Type-Options':'nosniff'});
 res.end();
}
export function createMeasurementHandler({
 enabled=false,approvedHost=null,stateDir=null,campaigns=[],
 clock=()=>new Date(),maxEventsPerMinute=120
}={}){
 // Website approval ALONE does not activate this telemetry capability.
 if(!enabled)return (req,res)=>respond(res,404);
 const allowed=hostName(approvedHost);
 if(!Array.isArray(campaigns)||campaigns.length>100)err('invalid_campaign_registry');
 const registry=campaigns.map(x=>campaignSpec(x.source,x.campaign));
 if(!Number.isSafeInteger(maxEventsPerMinute)||maxEventsPerMinute<1||
  maxEventsPerMinute>1000)err('invalid_global_rate_limit');
 // No public wiring, bind, listener, scheduler or network calls here.
 stateFolder(stateDir,{create:true});
 let minute=null,accepted=0;
 return async function handle(req,res){
  if(req.method!=='POST'||req.url!=='/__client001/measure'){
   respond(res,404);return;
  }
  // Host/Origin are browser safety checks, not authenticated proof of a human.
  // Caddy must separately restrict the real public host before activation.
  if(String(req.headers.host||'').toLowerCase()!==allowed||
   req.headers.origin!=='https://'+allowed||
   (req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')){
   respond(res,403);return;
  }
  if(!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers['content-type']||'')){
   respond(res,415);return;
  }
  try{
   let body='',size=0;
   for await(const chunk of req){
    size+=chunk.length;
    if(size>512){respond(res,413);return}
    body+=chunk.toString('utf8');
   }
   const beacon=validateBeacon(JSON.parse(body),registry);
   const d=clock();
   if(!(d instanceof Date)||Number.isNaN(d.getTime()))err('invalid_clock');
   const nowMinute=Math.floor(d.getTime()/60000);
   if(minute!==nowMinute){minute=nowMinute;accepted=0}
   if(accepted>=maxEventsPerMinute){respond(res,429);return}
   const day=d.toISOString().slice(0,10);
   const counts=readCounts(stateDir,day);
   const key=[beacon.source,beacon.campaign,beacon.stage].join(':');
   if((counts[key]??0)>=1000000)err('counter_limit_reached');
   counts[key]=(counts[key]??0)+1;
   writeCounts(stateDir,day,counts);
   accepted++;
   // No identifiers or customer revenue stored or returned.
   pruneAggregates(stateDir,day);
   respond(res,204);
  }catch{
   respond(res,400);
  }
 };
}
export function readMeasurementRows({stateDir,month}){
 if(typeof month!=='string'||!MONTH.test(month))err('invalid_month');
 if(!stateFolder(stateDir))return [];
 const rows=[];
 for(const entry of fs.readdirSync(stateDir).sort()){
  const match=/^aggregate-(\d{4}-\d{2}-\d{2})\.json$/.exec(entry);
  if(!match||!match[1].startsWith(month)||!validDay(match[1]))continue;
  const day=match[1],counts=readCounts(stateDir,day);
  for(const [key,count] of Object.entries(counts)){
   const [source,campaign,stage]=key.split(':');
   const short=crypto.createHash('sha256').update(day+':'+key).digest('hex').slice(0,12);
   rows.push(normalizeGrowthRow({day,source,campaign,source_type:'web',stage,
    count,evidence:'technical',evidence_ref:'aggregate-'+short}));
  }
 }
 return rows;
}
const out=v=>v===null?'Not evidenced':String(v);
export function renderMonthlyImpact({month,webRows=[],ownerRows=[],distributionRows=[]}){
 if(typeof month!=='string'||!MONTH.test(month))err('invalid_month');
 // normalizeGrowthRow returns explicit nulls; strip those only before
 // validating the immutable normalized aggregate rows a second time.
 const normalizeAgain=value=>{
  const clean={...value};
  for(const key of ['amount_cents','currency','campaign'])
   if(clean[key]===null)delete clean[key];
  return normalizeGrowthRow(clean);
 };
 const all=[...webRows,...ownerRows,...distributionRows].map(normalizeAgain)
  .filter(x=>x.day.startsWith(month));
 const summary=summarizeGrowth(all);
 const observed=stage=>all.some(r=>r.stage===stage)?summary.stage_counts[stage]:null;
 const gross=summary.documented_or_reported_customer_gross_cents;
 const lines=[
  'ON THE GO | EVIDENCE-FIRST IMPACT | '+month,
  'Report status: measured signals only; not a customer sales or fee invoice.',
  'Evercraft distribution entries: '+out(observed('distributed')),
  'Page-view signals (not unique people): '+out(observed('page_visit')),
  'CTA intent signals (not calls or bookings): '+out(observed('cta_intent')),
  'Documented/owner-reported inquiries: '+out(observed('inquiry')),
  'Documented/owner-reported bookings: '+out(observed('booked')),
  'Documented/owner-reported paid services: '+out(observed('completed_paid')),
  'Owner-supported FIRST paid visits: '+
   out(summary.owner_supported_first_time_paid_jobs),
  'Owner-supported first paid visits ASSOCIATED with coded campaigns: '+
   out(summary.owner_supported_campaign_associated_first_time_paid_jobs),
  'Owner-supported associated gross sales: '+
   (summary.owner_supported_campaign_associated_customer_gross_cents===null?
    'Not evidenced':
    '
   (gross===null?'Not evidenced':'$'+(gross/100).toFixed(2)+' (not independently attributable)'),
  'Evercraft verified incremental revenue: NOT ESTABLISHED',
  'Evercraft performance-based fee: NOT ESTABLISHED (separate agreement required)',
  'Limitations: signals may include bots/reloads; source tags are self-asserted; no unique visitors, completed calls, confirmed bookings or sales can be inferred from web events.',
  'No personal details, call records, customer financial access or owner daily reporting requested.'
 ];
 return lines.join('\n')+'\n';
}
+(summary.owner_supported_campaign_associated_customer_gross_cents/100).toFixed(2)+
    ' (owner-supported; association is NOT incremental lift)'),
  'Customer gross associated with provided outcome records: '+
   (gross===null?'Not evidenced':'$'+(gross/100).toFixed(2)+' (not independently attributable)'),
  'Evercraft verified incremental revenue: NOT ESTABLISHED',
  'Evercraft performance-based fee: NOT ESTABLISHED (separate agreement required)',
  'Limitations: signals may include bots/reloads; source tags are self-asserted; no unique visitors, completed calls, confirmed bookings or sales can be inferred from web events.',
  'No personal details, call records, customer financial access or owner daily reporting requested.'
 ];
 return lines.join('\n')+'\n';
}
