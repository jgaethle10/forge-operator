// Read-only NYC DOT publisher observation. No raw driver/session identifiers,
// domain-store writes, scheduler, or report release authority.
import {createHash} from 'node:crypto';
const ENDPOINT='https://data.cityofnewyork.us/resource/kj7g-u4gp.json';
const VALID=new Set(['PAID','ROAMING','DISCONNECTED']);
function dateOnly(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(value))throw Error('invalid_publisher_date');
 const d=value.slice(0,10),t=Date.parse(d+'T00:00:00Z');
 if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==d)throw Error('invalid_publisher_date');
 return d;
}
function count(v){
 if(typeof v!=='number'&&(typeof v!=='string'||!/^\d+$/.test(v)))throw Error('invalid_publisher_count');
 const n=Number(v);if(!Number.isSafeInteger(n)||n<0)throw Error('invalid_publisher_count');return n;
}
function canonicalDecimal(v){
 if(typeof v==='number'&&!Number.isFinite(v))throw Error('publisher_metric_invalid');
 if(typeof v!=='number'&&typeof v!=='string')throw Error('publisher_metric_invalid');
 const raw=String(v);if(raw.length>80||! /^-?\d+(?:\.\d+)?$/.test(raw))throw Error('publisher_metric_invalid');
 const negative=raw.startsWith('-');const [whole,fraction='']=raw.replace(/^-/,'').split('.');
 const integer=whole.replace(/^0+(?=\d)/,'');const decimal=fraction.replace(/0+$/,'');
 return (negative&&(integer!=='0'||decimal)?'-':'')+integer+(decimal?'.'+decimal:'');
}
function aggregateMetrics(row,n){
 const out={};
 for(const [key,countKey,sumKey] of [['energy_kwh','energy_count','energy_sum'],['charge_duration_min','duration_count','duration_sum']]){
  const measured=count(row[countKey]);if(measured>n)throw Error('publisher_metric_count_inconsistent');
  const value=row[sumKey];
  if(measured===0){if(value!==null&&value!==undefined)throw Error('publisher_metric_sum_inconsistent');out[key]={measured_rows:0,sum:null};}
  else{out[key]={measured_rows:measured,sum:canonicalDecimal(value)};}
 }
 return out;
}
function monthStart(year,month){return new Date(Date.UTC(year,month,1)).toISOString().slice(0,10);}
export function publisherMonths(now){
 const date=new Date(now);
 if(!Number.isFinite(+date))throw Error('invalid_clock');
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
 const y=Number(day.slice(0,4)),m=Number(day.slice(5,7))-1;
 return {day,months:[0,1,2].map(i=>({start:monthStart(y,m-i),end:monthStart(y,m-i+1)}))};
}
async function query(fetchImpl,params){
 const url=new URL(ENDPOINT);
 for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);
 const r=await fetchImpl(url.toString(),{method:'GET',redirect:'error',headers:{accept:'application/json','user-agent':'Evercraft-AliEV/1.0'},signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error('publisher_http_failure');
 const body=await r.json();
 if(!Array.isArray(body)||body.length>=100)throw Error('publisher_shape_or_limit');
 return body;
}
export async function observeNycSessionPublisher({fetchImpl=fetch,now=new Date()}={}){
 const {day,months}=publisherMonths(now);
 const result={schema:'evercraft.aliev.nyc-session-publisher-observation.v1',checked_at:new Date(now).toISOString(),source_url:ENDPOINT,publisher_row_count:null,latest_published_local_date:null,publisher_metrics:null,aggregate_fingerprint_sha256:null,partitions:[],state:'held',source_ingest_performed:false,source_scan_receipt_verified:false,report_release_authorized:false,privacy:'aggregate queries only; driver_id and id_tag not requested'};
 try{
  const summary=await query(fetchImpl,{'$select':'count(*) as rows,max(date) as latest_date,count(energy_provided_kwh) as energy_count,sum(energy_provided_kwh) as energy_sum,count(charge_duration_min) as duration_count,sum(charge_duration_min) as duration_sum','$limit':'2'});
  if(summary.length!==1)throw Error('publisher_summary_shape');
  const total=count(summary[0].rows);
  const latest=total===0&&summary[0].latest_date==null?null:dateOnly(summary[0].latest_date);
  if((total===0&&latest!==null)||(latest!==null&&latest>day))throw Error('publisher_summary_inconsistent');
  result.publisher_row_count=total;result.latest_published_local_date=latest;
  result.publisher_metrics=aggregateMetrics(summary[0],total);
  let checkedRows=0;
  for(const month of months){
   const rows=await query(fetchImpl,{'$select':'session_status,count(*) as rows,max(date) as latest_date,count(energy_provided_kwh) as energy_count,sum(energy_provided_kwh) as energy_sum,count(charge_duration_min) as duration_count,sum(charge_duration_min) as duration_sum','$where':"date >= '"+month.start+"T00:00:00' AND date < '"+month.end+"T00:00:00'",'$group':'session_status','$limit':'100'});
   const statuses=new Map(),statusMetrics=new Map();let sourceRows=0,validRows=0,last=null;
   for(const r of rows){
    const status=r.session_status==null?'UNSPECIFIED':r.session_status;
    if(typeof status!=='string'||!/^[A-Z][A-Z_ -]{0,39}$/.test(status)||statuses.has(status))throw Error('publisher_status_shape');
    const n=count(r.rows),d=dateOnly(r.latest_date);
    if(n===0||d<month.start||d>=month.end||d>day||latest===null||d>latest)throw Error('publisher_partition_inconsistent');
    statuses.set(status,n);statusMetrics.set(status,{latest_published_local_date:d,...aggregateMetrics(r,n)});sourceRows+=n;if(VALID.has(status))validRows+=n;
    if(!Number.isSafeInteger(sourceRows)||!Number.isSafeInteger(validRows))throw Error('publisher_count_overflow');
    if(last===null||d>last)last=d;
   }
   checkedRows+=sourceRows;if(!Number.isSafeInteger(checkedRows)||checkedRows>total)throw Error('publisher_total_inconsistent');
   result.partitions.push({month:month.start.slice(0,7),publisher_rows:sourceRows,valid_status_rows:validRows,other_status_rows:sourceRows-validRows,status_counts:Object.fromEntries([...statuses].sort(([a],[b])=>a<b?-1:a>b?1:0)),status_metrics:Object.fromEntries([...statusMetrics].sort(([a],[b])=>a<b?-1:a>b?1:0)),latest_published_local_date:last,calendar_month_complete_verified:false});
  }
  const newestPartition=result.partitions.map(p=>p.latest_published_local_date).filter(Boolean).sort().at(-1)??null;
  if(latest!==null&&latest>=months.at(-1).start&&newestPartition!==latest)throw Error('publisher_recent_watermark_inconsistent');
  // Change signal only: corrections that cancel in these aggregates, older partitions and row-level changes may remain invisible.
  result.aggregate_fingerprint_sha256=createHash('sha256').update(JSON.stringify({source_url:ENDPOINT,publisher_row_count:total,latest_published_local_date:latest,publisher_metrics:result.publisher_metrics,partitions:result.partitions})).digest('hex');
  result.state='publisher_observed_not_ingested';
 }catch{
  result.state='held_publisher_unavailable_or_inconsistent';
  result.publisher_row_count=null;result.latest_published_local_date=null;result.publisher_metrics=null;result.aggregate_fingerprint_sha256=null;result.partitions=[];
 }
 return result;
}

/** Compare bounded aggregate observations, never declare full raw-corpus equality or ingest authority. */
export function compareNycSessionPublisherObservations(previous,current){
 const valid=x=>x?.schema==='evercraft.aliev.nyc-session-publisher-observation.v1'&&x.state==='publisher_observed_not_ingested'&&x.source_url===ENDPOINT&&typeof x.aggregate_fingerprint_sha256==='string'&&/^[a-f0-9]{64}$/.test(x.aggregate_fingerprint_sha256)&&Number.isFinite(Date.parse(x.checked_at))&&Array.isArray(x.partitions)&&x.partitions.length===3&&x.partitions.every(p=>typeof p.month==='string'&&/^\d{4}-(?:0[1-9]|1[0-2])$/.test(p.month));
 const base={schema:'evercraft.aliev.nyc-aggregate-comparison.v1',raw_corpus_equality_verified:false,source_ingest_authorized:false,live_refresh_verified:false};
 if(!valid(previous)||!valid(current)||Date.parse(current.checked_at)<Date.parse(previous.checked_at))return {...base,state:'HELD_COMPARISON_UNAVAILABLE'};
 if(previous.partitions.map(p=>p.month).join(',')!==current.partitions.map(p=>p.month).join(','))return {...base,state:'ROLLING_WINDOW_CHANGED_REBASE_REQUIRED'};
 return {...base,state:previous.aggregate_fingerprint_sha256===current.aggregate_fingerprint_sha256?'NO_AGGREGATE_CHANGE_DETECTED':'AGGREGATE_CHANGE_DETECTED_RECONCILE'};
}
