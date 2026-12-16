// Date-close nomination on the existing company heartbeat. Not a scheduler,
// report generator, publication grant, or external handoff.
const zone='America/Los_Angeles';
const first='2026-12-16'; // EOD 007 (Dec 15) already assigned to Harbor.
const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
function day(at){
 const fields=Object.fromEntries(formatter.formatToParts(at).map(p=>[p.type,p.value]));
 return fields.year+'-'+fields.month+'-'+fields.day;
}
function shift(date,delta){
 const d=new Date(date+'T00:00:00Z');
 d.setUTCDate(d.getUTCDate()+delta);return d.toISOString().slice(0,10);
}
function midnight(date){
 const utc=Date.parse(date+'T00:00:00Z');
 for(let h=0;h<=12;h++){
  const t=new Date(utc+h*3600000);
  if(day(t)===date&&day(new Date(t.getTime()-1))!==date)return t.toISOString();
 }
 throw Error('eod_midnight_not_resolved');
}
export function planEodClose({now=new Date(),previousTick=null,enabled=false}={}){
 if(enabled!==true)return {status:'disabled',candidates:[],publication_authorized:false};
 const at=new Date(now);
 if(!Number.isFinite(at.getTime()))throw Error('eod_clock_invalid');
 const latest=shift(day(at),-1);
 if(latest<first)return {status:'before_native_cutover',candidates:[],publication_authorized:false};
 let start=latest;
 if(previousTick!==null){
  if(!Number.isSafeInteger(previousTick)||previousTick<0||previousTick>Math.floor(at.getTime()/300000))throw Error('eod_prior_tick_invalid');
  const last=day(new Date(previousTick*300000));
  if(last<latest)start=last<first?first:last;
 }
 const dates=[];
 for(let d=start;d<=latest&&dates.length<7;d=shift(d,1))dates.push(d);
 // Never silently discard an outage longer than the bounded catchup window.
 if(dates.at(-1)!==latest)return {status:'held_backlog_exceeds_bound',from:start,through:latest,candidates:[],publication_authorized:false};
 return {status:'review_candidates',closed_through:latest,publication_authorized:false,
  candidates:dates.map(date=>({
   work_key:'eod:'+date, dedupe_key:'evercraft-eod:'+date,
   mission_key:'evercraft-one-company-heartbeat-2026-11',
   lane_key:'systemia-core',priority:2,action:'reconcile_and_prepare_daily_eod_for_harbor',
   report_date:date,window_start_utc:midnight(date),window_end_utc:midnight(shift(date,1)),
   time_zone:zone,destination:'harbor',publication_target:'evercraft-company-facebook-only',
   required_steps:['reconcile_existing_date_package_and_receipt','close_verified_department_evidence','render_actual_source_bound_graphics','independent_editorial_and_media_review','admit_existing_authenticated_harbor_handoff'],
   authority:'existing_systemia_goal_review_required',execution_authorized:false,
   dispatch_authorized:false,publication_authorized:false
  }))};
}
