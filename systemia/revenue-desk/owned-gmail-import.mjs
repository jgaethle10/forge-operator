import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';

// User-authorized Gmail API on an Evercraft-owned node. Metadata only.
// No OAuth grant creation, body, attachment, send endpoint, or send authority.
const BASE='https://gmail.googleapis.com/gmail/v1/users/me/messages';
const HEADERS=['From','To','Cc','Bcc','Auto-Submitted','X-Autoreply','X-Autorespond','X-Failed-Recipients'];
const ADDRESS=/[a-zA-Z0-9_.!#$%&'*+/=?^_{|}~-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const clean=v=>String(v??'').trim();
function readFileStrict(file){
 if(!file||!path.isAbsolute(file))throw Error('gmail_private_absolute_file_required');
 const st=fs.lstatSync(file);
 if(!st.isFile()||st.isSymbolicLink()||(st.mode&0o077)!==0)throw Error('gmail_private_file_permissions_invalid');
 return fs.readFileSync(file,'utf8');
}
function addresses(value){
 const raw=clean(value);
 if(!raw)return [];
 const found=raw.match(ADDRESS)||[];
 // Unsupported quoted/group recipient layouts must fail closed downstream.
 if((raw.match(/@/g)||[]).length!==found.length)return [];
 return [...new Set(found.map(x=>x.toLowerCase()))];
}
export function parseGmailMetadata(m){
 const h={};
 for(const x of m?.payload?.headers||[]){
  const name=clean(x.name).toLowerCase();
  if(HEADERS.some(y=>y.toLowerCase()===name))h[name]=clean(x.value);
 }
 const outbound=(Array.isArray(m?.labelIds)?m.labelIds:[]).includes('SENT');
 const to=[...new Set([...addresses(h.to),...addresses(h.cc),...addresses(h.bcc)])];
 const from=addresses(h.from)[0]||null;
 const auto=/auto-(replied|generated)|auto/i.test(h['auto-submitted']||'')||
   Boolean(h['x-autoreply']||h['x-autorespond']);
 const bounced=Boolean(h['x-failed-recipients'])||
   /^(mailer-daemon|postmaster)@/i.test(from||'');
 const internalTime=Number(m?.internalDate);
 if(!Number.isFinite(internalTime)||internalTime<=0)throw Error('gmail_message_timestamp_unavailable');
 if(!clean(m.id))throw Error('gmail_message_id_missing');
 return {message_id:clean(m.id),thread_id:clean(m.threadId)||null,
  direction:outbound?'outbound':'inbound',
  occurred_at:new Date(internalTime).toISOString(),
  from_address:from,to_addresses:to,is_auto_reply:auto,is_bounce:bounced,
  failed_recipient_addresses:!outbound&&bounced?addresses(h['x-failed-recipients']):[]};
}
const sleepDefault=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const transientReasons=new Set(['rateLimitExceeded','userRateLimitExceeded','RATE_LIMIT_EXCEEDED','USER_RATE_LIMIT_EXCEEDED','backendError']);
async function classifyFailure(response){
 let data;try{data=await response.json()}catch{}
 const reasons=[...(Array.isArray(data?.error?.errors)?data.error.errors:[]),...(Array.isArray(data?.error?.details)?data.error.details:[])].map(x=>x?.reason).filter(x=>typeof x==='string');
 const status=response?.status;
 const retryable=status===429||[500,502,503,504].includes(status)||(status===403&&reasons.length>0&&reasons.every(x=>transientReasons.has(x)));
 const code=retryable?(status===403||status===429?'rate_limited_hold':'transient_provider_hold'):
  status===401||status===403?'authorization_or_scope_hold':status===404?'message_missing_hold':'api_fetch_failed';
 return {retryable,code};
}
function retryAfterMs(response){
 const raw=response?.headers?.get?.('retry-after');
 if(!raw)return 0;
 const seconds=Number(raw);
 if(Number.isFinite(seconds)&&seconds>=0)return seconds*1000;
 const date=Date.parse(raw);
 return Number.isFinite(date)?Math.max(0,date-Date.now()):0;
}
// Request starts share one pacing queue, including retries. Do not retry
// permission errors or explicit long provider delays, or print provider text.
function reader({accessToken,fetchImpl,requestIntervalMs,maxRetries,sleep,onProgress}){
 let queue=Promise.resolve(),lastStart=0;
 async function pace(){
  const turn=queue.then(async()=>{
   const wait=Math.max(0,lastStart+requestIntervalMs-Date.now());
   if(wait)await sleep(wait);
   lastStart=Date.now();
  });
  queue=turn.catch(()=>{});await turn;
 }
 return async function getJson(url,stage){
  for(let attempt=0;;attempt++){
   await pace();
   let response;
   try{response=await fetchImpl(url,{method:'GET',headers:{Authorization:'Bearer '+accessToken,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(30000)});}
   catch{throw Error('gmail_'+stage+'_transport_hold')}
   if(response?.ok)return response.json();
   const failure=await classifyFailure(response);
   const delay=Math.max(1000*2**attempt,retryAfterMs(response));
   if(!failure.retryable||attempt>=maxRetries||delay>30000)throw Error('gmail_'+stage+'_'+failure.code);
   onProgress?.({stage:'retry',request_stage:stage,http_status:response.status,attempt:attempt+1,wait_ms:delay});
   await sleep(delay);
  }
 };
}
// Full pagination for this query, not necessarily complete historical coverage.
// A short rolling query cannot establish historical contact freshness.
export async function fetchOwnedGmailMetadata({
 accessToken,now=new Date().toISOString(),lookbackHours=30,
 maxPages=200,fetchImpl=globalThis.fetch,concurrency=lookbackHours===null?1:6,
 requestIntervalMs=lookbackHours===null?150:0,maxRetries=2,sleep=sleepDefault,onProgress
}={}){
 if(typeof accessToken!=='string'||accessToken.length<16)throw Error('gmail_owned_access_token_required');
 const at=Date.parse(now);
 if(!Number.isFinite(at))throw Error('gmail_window_clock_invalid');
 if(!Number.isInteger(maxPages)||maxPages<1||maxPages>500||
    !Number.isInteger(concurrency)||concurrency<1||concurrency>12)
   throw Error('gmail_pagination_limits_invalid');
 if(!Number.isInteger(requestIntervalMs)||requestIntervalMs<0||requestIntervalMs>10000||
    !Number.isInteger(maxRetries)||maxRetries<0||maxRetries>3||typeof sleep!=='function'||
    (onProgress!==undefined&&typeof onProgress!=='function'))throw Error('gmail_request_policy_invalid');
 const getJson=reader({accessToken,fetchImpl,requestIntervalMs,maxRetries,sleep,onProgress});
 if(lookbackHours!==null&&(!Number.isInteger(lookbackHours)||lookbackHours<25||lookbackHours>24*365))
   throw Error('gmail_lookback_window_invalid');
 let q='in:anywhere -in:drafts';
 if(lookbackHours!==null)q+=' after:'+Math.floor((at-lookbackHours*3600000)/1000);
 let nextPage=null,page=0;
 const ids=new Set();
 do{
  if(page>=maxPages)throw Error('gmail_history_page_limit_incomplete');
  const params=new URLSearchParams({q,maxResults:'500',includeSpamTrash:'true'});
  if(nextPage)params.set('pageToken',nextPage);
  const result=await getJson(BASE+'?'+params.toString(),'list');
  if(!Array.isArray(result.messages)&&result.messages!==undefined)
    throw Error('gmail_message_list_invalid');
  for(const x of result.messages||[]){
   if(!clean(x.id))throw Error('gmail_list_message_id_missing');
   ids.add(x.id);
  }
  nextPage=result.nextPageToken||null;
  page++;
  onProgress?.({stage:'listing',pages:page,distinct_ids:ids.size,listing_exhausted:!nextPage});
 }while(nextPage);
 const uniqueIds=[...ids];
 const rows=[];
 for(let i=0;i<uniqueIds.length;i+=concurrency){
  const batch=uniqueIds.slice(i,i+concurrency);
  const found=await Promise.all(batch.map(async id=>{
   const qs=new URLSearchParams({format:'metadata'});
   for(const h of HEADERS)qs.append('metadataHeaders',h);
   const data=await getJson(BASE+'/'+encodeURIComponent(id)+'?'+qs.toString(),'metadata');
   if(data?.id!==id||data.labelIds?.includes('DRAFT'))throw Error('gmail_metadata_identity_or_draft_hold');
   return parseGmailMetadata(data);
  }));
  rows.push(...found);
  if(rows.length===uniqueIds.length||Math.floor(rows.length/100)>Math.floor(i/100))onProgress?.({stage:'metadata',completed:rows.length,total:uniqueIds.length});
 }
 if(rows.length!==uniqueIds.length)throw Error('gmail_history_metadata_incomplete');
 return {schema:'evercraft.systemia.gmail-owned-metadata-snapshot.v1',
   observed_at:now,mailbox_scope:lookbackHours===null?'accessible_full_history':'lookback_hours_'+lookbackHours,
   requested_query:q,listing_pages:page,listing_exhausted:true,
   messages:rows,source:'authenticated_gmail_readonly_api',
   provider_send_performed:false,full_history_confirmed:lookbackHours===null};
}
// Owner-private resumable archive. This is intentionally NOT a current
// Gmail coverage report: a multi-session scan can be stale or incomplete
// relative to today's mailbox, even when every initially listed ID was read.
const archiveSchema='evercraft.systemia.gmail-history-checkpoint.v1';
const idValid=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,256}$/.test(x);
function ownerDir(dir){
 if(typeof dir!=='string'||!path.isAbsolute(dir)||path.normalize(dir)!==dir||fs.realpathSync(dir)!==dir)throw Error('gmail_archive_directory_hold');
 const s=fs.lstatSync(dir);
 if(!s.isDirectory()||s.uid!==process.getuid()||(s.mode&0o077))throw Error('gmail_archive_directory_hold');
}
function archiveRead(file,max){
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{const s=fs.fstatSync(fd);if(!s.isFile()||s.uid!==process.getuid()||(s.mode&0o077)||s.nlink!==1||s.size>max)throw Error('gmail_archive_file_hold');return fs.readFileSync(fd,'utf8')}finally{fs.closeSync(fd)}
}
function archiveWrite(file,value){
 const tmp=file+'.'+randomUUID()+'.tmp';
 const fd=fs.openSync(tmp,'wx',0o600);
 try{fs.writeFileSync(fd,JSON.stringify(value));fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
 try{fs.renameSync(tmp,file);const d=fs.openSync(path.dirname(file),'r');try{fs.fsyncSync(d)}finally{fs.closeSync(d)}}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
}
function archiveAppend(file,row){
 const fd=fs.openSync(file,fs.constants.O_WRONLY|fs.constants.O_APPEND|fs.constants.O_CREAT|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK,0o600);
 try{const s=fs.fstatSync(fd);if(!s.isFile()||s.uid!==process.getuid()||(s.mode&0o077)||s.nlink!==1)throw Error('gmail_archive_file_hold');fs.writeFileSync(fd,JSON.stringify(row)+'\n');fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
export async function collectOwnedGmailArchiveSlice({
 accessToken,checkpointDir,mailboxBindingRef,scope='sent',maxRequests=150,
 maxPages=500,requestIntervalMs=1500,fetchImpl=globalThis.fetch,
 sleep=sleepDefault,onProgress
}={}){
 if(typeof accessToken!=='string'||accessToken.length<16||
    !/^[a-f0-9]{64}$/.test(mailboxBindingRef??'')||!['sent','all'].includes(scope)||
    !Number.isInteger(maxRequests)||maxRequests<1||maxRequests>500||
    !Number.isInteger(maxPages)||maxPages<1||maxPages>500||
    !Number.isInteger(requestIntervalMs)||requestIntervalMs<1000||requestIntervalMs>10000)
  throw Error('gmail_archive_input_hold');
 ownerDir(checkpointDir);
 const lock=path.join(checkpointDir,'.archive-lock'),manifest=path.join(checkpointDir,'listing.json'),journal=path.join(checkpointDir,'metadata.jsonl');
 try{fs.mkdirSync(lock,{mode:0o700})}catch(e){if(e.code==='EEXIST')throw Error('gmail_archive_lock_hold');throw e}
 try{
  const query='in:anywhere -in:drafts'+(scope==='sent'?' in:sent':'');
  let m;
  if(fs.existsSync(manifest))m=JSON.parse(archiveRead(manifest,64000000));
  else{
   if(fs.existsSync(journal))throw Error('gmail_archive_manifest_missing_hold');
   m={schema:archiveSchema,mailbox_binding_ref:mailboxBindingRef,scope,query,
    started_at:new Date().toISOString(),pages:0,ids:[],next_page:null,listing_exhausted:false};
   archiveWrite(manifest,m);
  }
  if(m.schema!==archiveSchema||m.mailbox_binding_ref!==mailboxBindingRef||m.scope!==scope||
    m.query!==query||!Number.isFinite(Date.parse(m.started_at))||!Number.isInteger(m.pages)||
    m.pages<0||m.pages>maxPages||!Array.isArray(m.ids)||m.ids.length>m.pages*500||
    m.ids.some(x=>!idValid(x))||new Set(m.ids).size!==m.ids.length||
    typeof m.listing_exhausted!=='boolean'||(m.next_page!==null&&
     (typeof m.next_page!=='string'||!m.next_page.length||m.next_page.length>8192))||
    (m.listing_exhausted&&m.next_page!==null)||(!m.listing_exhausted&&m.pages>0&&m.next_page===null))
   throw Error('gmail_archive_manifest_hold');
  const rows=[];
  if(fs.existsSync(journal)){
   const raw=archiveRead(journal,268435456);
   if(raw&&!raw.endsWith('\n'))throw Error('gmail_archive_journal_truncated_hold');
   for(const line of raw.split('\n').filter(Boolean)){
    const r=JSON.parse(line);
    if(!m.listing_exhausted||r.message_id!==m.ids[rows.length]||
      !['inbound','outbound'].includes(r.direction)||!Array.isArray(r.to_addresses)||
      !Number.isFinite(Date.parse(r.occurred_at)))throw Error('gmail_archive_journal_hold');
    rows.push(r);
   }
  }
  const getJson=reader({accessToken,fetchImpl,requestIntervalMs,maxRetries:0,sleep,onProgress});
  let requests=0,reason=null;
  try{
   while(!m.listing_exhausted&&requests<maxRequests){
    if(m.pages>=maxPages)throw Error('gmail_history_page_limit_incomplete');
    const params=new URLSearchParams({q:query,maxResults:'500',includeSpamTrash:'true'});
    if(m.next_page)params.set('pageToken',m.next_page);
    requests++;
    const result=await getJson(BASE+'?'+params.toString(),'list');
    if(!result||(!Array.isArray(result.messages)&&result.messages!==undefined)||
       (result.messages||[]).some(x=>!idValid(x?.id))||(result.messages||[]).length>500)
      throw Error('gmail_archive_listing_hold');
    const next=result.nextPageToken||null;
    if(next!==null&&(typeof next!=='string'||next.length>8192||next===m.next_page))throw Error('gmail_archive_page_token_hold');
    m={...m,pages:m.pages+1,ids:[...new Set([...m.ids,...(result.messages||[]).map(x=>x.id)])],next_page:next,listing_exhausted:next===null};
    archiveWrite(manifest,m);
    onProgress?.({stage:'listing',pages:m.pages,distinct_ids:m.ids.length,listing_exhausted:m.listing_exhausted});
   }
   while(m.listing_exhausted&&rows.length<m.ids.length&&requests<maxRequests){
    const id=m.ids[rows.length],qs=new URLSearchParams({format:'metadata'});
    for(const h of HEADERS)qs.append('metadataHeaders',h);
    requests++;
    const data=await getJson(BASE+'/'+encodeURIComponent(id)+'?'+qs.toString(),'metadata');
    if(data?.id!==id||data.labelIds?.includes('DRAFT'))throw Error('gmail_metadata_identity_or_draft_hold');
    const row=parseGmailMetadata(data);
    if(scope==='sent'&&row.direction!=='outbound')throw Error('gmail_archive_sent_label_changed_hold');
    archiveAppend(journal,row);rows.push(row);
    if(rows.length%100===0||rows.length===m.ids.length)onProgress?.({stage:'metadata',completed:rows.length,total:m.ids.length});
   }
  }catch(e){
   if(!/^gmail_[a-z0-9_]+$/.test(e?.message??''))throw e;
   reason=e.message;
  }
  const complete=m.listing_exhausted&&rows.length===m.ids.length&&!reason;
  return {schema:'evercraft.systemia.gmail-archive-slice-receipt.v1',
   state:reason?'held':complete?'listed_archive_collected':'checkpoint_saved',reason,scope,
   scan_started_at:m.started_at,pages:m.pages,listing_exhausted:m.listing_exhausted,
   listed_ids:m.ids.length,metadata_saved:rows.length,requests_this_slice:requests,
   checkpoint_saved:true,listed_archive_collected:complete,full_history_confirmed:false,
   provider_quota_verified:false,coverage_verified:false,send_authority:false,
   provider_send_performed:false};
 }finally{fs.rmdirSync(lock)}
}
export function savePrivateGmailSnapshot({snapshot,outFile}={}){
 if(!outFile||!path.isAbsolute(outFile))throw Error('private_gmail_snapshot_path_required');
 const parent=fs.lstatSync(path.dirname(outFile));
 if(!parent.isDirectory()||parent.isSymbolicLink()||(parent.mode&0o077)!==0)
  throw Error('private_gmail_snapshot_dir_invalid');
 const fd=fs.openSync(outFile,'wx',0o600);
 try{fs.writeFileSync(fd,JSON.stringify(snapshot,null,2)+'\n','utf8');fs.fsyncSync(fd);}
 finally{fs.closeSync(fd);}
 return {saved:true,count:snapshot.messages.length,read_only:true};
}
async function main(){
 const flag=name=>{const at=process.argv.indexOf(name);return at>=0?process.argv[at+1]:null;};
 const secret=readFileStrict(flag('--oauth-token-file')).trim();
 const horizon=flag('--full-history')==='1'?null:Number(flag('--lookback-hours')||30);
 const snapshot=await fetchOwnedGmailMetadata({accessToken:secret,lookbackHours:horizon});
 const saved=savePrivateGmailSnapshot({snapshot,outFile:flag('--out-file')});
 console.log(JSON.stringify({schema:'evercraft.systemia.gmail-readonly-import-summary.v1',
  imported:saved.count,pages:snapshot.listing_pages,full_history:snapshot.full_history_confirmed,
  sent:snapshot.messages.filter(x=>x.direction==='outbound').length,
  no_send:true,private_output:true}));
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)
 main().catch(e=>{console.error('OWNED_GMAIL_IMPORT_HELD '+String(e?.message||e).slice(0,160));process.exitCode=1;});
