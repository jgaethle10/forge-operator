// Read-only evidence review for the existing five-minute company heartbeat.
// No network, source refresh, ingest, customer records, or dispatch authority.
import fs from 'node:fs';
import path from 'node:path';
const BASELINE='systemia/rivet/session-coverage-baseline.json';
const WORKFLOW='systemia/organism/rivet-session-freshness.workflow.json';
const HASH=/^[a-f0-9]{64}$/;
const count=x=>Number.isSafeInteger(x)&&x>=0;
function read(file){return JSON.parse(fs.readFileSync(file,'utf8'));}
function validDate(value,now){const t=Date.parse(value);return Number.isFinite(t)&&t<=now?t:null;}
export function inspectAliEvSessionContinuity({root=process.cwd(),now=new Date(),indexFile=''}={}){
 const at=+new Date(now);if(!Number.isFinite(at))throw Error('aliev_session_clock_invalid');
 const report={schema:'evercraft.kaidance.aliev-session-continuity.v1',
  observed_at:new Date(at).toISOString(),mission_key:'rivet-us-session-sprawl-001',
  owner:'systemia',canonical_domain:'observed_sessions',heartbeat_seconds:300,
  source_recheck_target_seconds:3600,historical_sweep_target_hours:6,
  historical_baseline:null,source_index:{state:'not_connected',indexed_records:null,index_updated_at:null},
  refresh_state:'unknown',last_verified_source_scan_at:null,latest_observed_at:null,
  report_consumption_verified:false,live_source_refresh_verified:false,
  source_ingest_authorized:false,execution_authorized:false,commercial_release_authorized:false};
 try{
  const b=read(path.join(root,BASELINE));
  if(b.schema==='evercraft.rivet.session-coverage-baseline.v2'&&b.mission_id===report.mission_key&&
    validDate(b.as_of,at)!==null&&[b.accepted_spatial_site_period_rows,b.unique_spatial_sites,b.observed_sessions_represented,b.jurisdiction_count].every(count)){
   report.historical_baseline={as_of:b.as_of,spatial_site_period_rows:b.accepted_spatial_site_period_rows,
    unique_spatial_sites:b.unique_spatial_sites,observed_sessions_represented:b.observed_sessions_represented,
    jurisdiction_count:b.jurisdiction_count,live:false};
  }
 }catch{}
 try{
  const w=read(path.join(root,WORKFLOW));
  if(w.schema==='evercraft.systemia.workflow-manifest.v1'&&w.workflow_key==='rivet-session-freshness'&&
     w.operational_network_requests_allowed===false&&w.compatibility_bridge_retired===true)
    report.refresh_state='held_owned_source_reconciliation_required';
 }catch{}
 if(indexFile){
  report.source_index.state='invalid_or_unavailable';
  try{
   if(!path.isAbsolute(indexFile)||!indexFile.endsWith('/domains/observed_sessions/index.json')||
      fs.realpathSync(indexFile)!==indexFile)throw Error('invalid_index_path');
   const fd=fs.openSync(indexFile,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
   let x;
   try{
    const st=fs.fstatSync(fd);
    if(!st.isFile()||(st.mode&0o077)!==0||st.size>32*1024*1024||st.uid!==process.getuid())throw Error('invalid_index_file');
    x=JSON.parse(fs.readFileSync(fd,'utf8'));
   }finally{fs.closeSync(fd);}
   if(x?.schema!=='evercraft.aliev.domain-index.v1'||x.domain!=='observed_sessions'||
      !x.entries||typeof x.entries!=='object'||Array.isArray(x.entries)||validDate(x.updated_at,at)===null)
     throw Error('invalid_index_schema');
   const entries=Object.values(x.entries);
   if(entries.some(e=>!HASH.test(e?.sha256||'')||!count(e.byte_count)||e.byte_count===0||validDate(e.retrieved_at,at)===null))throw Error('invalid_index_entry');
   report.source_index={state:'owner_local_index_readback_only',indexed_records:entries.length,index_updated_at:x.updated_at};
  }catch{}
 }
 return report;
}
export function alievSessionReviewCandidate(report){
 return {work_key:'aliev:session-freshness-reconcile',lane_key:'energy-infrastructure',priority:1,
  action:'reconcile_owned_aliev_session_ingest_freshness_and_report_consumption',
  authority:'systemia_operator_review_required',execution_authorized:false,
  source_ingest_authorized:false,report_release_authorized:false,
  evidence_ref:'source:systemia/organism/rivet-session-freshness.workflow.json',
  source_state:report.refresh_state};
}
