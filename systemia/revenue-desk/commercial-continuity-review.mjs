// Read-only projection of existing owned Revenue Desk evidence for Kaidance,
// Next Dollar OS and other authorized review surfaces. No independent CRM.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
const sha=b=>'sha256:'+createHash('sha256').update(b).digest('hex');
const stamp=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&/(?:Z|[+-]\d\d:\d\d)$/.test(x);
const token=x=>(typeof x==='string'&&x.length>0&&x.length<=256)||(Number.isSafeInteger(x)&&x>=0);
const obj=x=>x&&typeof x==='object'&&!Array.isArray(x);
const fail=()=>{throw Error('commercial_continuity_evidence_hold')};
const validId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,256}$/.test(x);
const allowed=new Set(['unique_metadata_match','ambiguous','not_matched','invalid_local_identity','provider_review_required','duplicate_local_claim']);
export function projectCommercialContinuity({historical,recent,now=new Date()}={}){
 if(!Number.isFinite(+now)||!obj(historical)||!obj(recent)||
 !stamp(historical.observed_at)||!stamp(recent.observed_at)||
 Date.parse(historical.observed_at)>+now||Date.parse(recent.observed_at)>+now||
 historical.full_history_confirmed!==false||historical.exact_body_verified!==false||historical.send_authority!==false||
 recent.schema!=='evercraft.systemia.gmail-owned-metadata-snapshot.v1'||recent.source!=='authenticated_gmail_readonly_api'||
 recent.provider_send_performed!==false||recent.listing_exhausted!==true||
 recent.full_history_confirmed!==false||recent.mailbox_scope!=='lookback_hours_30'||
 !Array.isArray(historical.results)||historical.results.length>10000||
 !Array.isArray(recent.messages)||recent.messages.length>50000)fail();
 const states=Object.fromEntries([...allowed].map(x=>[x,0])),localIds=new Set(),claims=new Set();
 for(const row of historical.results){
  if(!obj(row)||!token(row.local_id)||localIds.has(String(row.local_id))||!allowed.has(row.state))fail();
  localIds.add(String(row.local_id));states[row.state]++;
  if(row.state==='unique_metadata_match'||row.state==='ambiguous'||row.state==='duplicate_local_claim'||row.state==='not_matched'){
   if(!Array.isArray(row.matches)||row.matches.length>1000||row.matches.some(m=>!obj(m)||!validId(m.message_id)||!stamp(m.occurred_at)))fail();
   if(new Set(row.matches.map(m=>m.message_id)).size!==row.matches.length)fail();
   if(row.state==='unique_metadata_match'){
    if(row.matches.length!==1||claims.has(row.matches[0].message_id))fail();
    claims.add(row.matches[0].message_id);
   }
   if(row.state==='ambiguous'&&row.matches.length<2||row.state==='not_matched'&&row.matches.length!==0||row.state==='duplicate_local_claim'&&row.matches.length!==1)fail();
  }
 }
 const ids=new Set();let outbound=0,inbound=0;
 for(const msg of recent.messages){
  if(!obj(msg)||!validId(msg.message_id)||ids.has(msg.message_id)||!stamp(msg.occurred_at)||!['outbound','inbound'].includes(msg.direction))fail();
  ids.add(msg.message_id);if(msg.direction==='outbound')outbound++;else inbound++;
 }
 // Aggregate evidence only. No identifiers, contact details, bodies or
 // fabricated full-history clearance. Recent messages and historical rows
 // may overlap; never sum them as commercial outreach.
 return {schema:'evercraft.revenue.commercial-continuity.v1',state:'partial_history_reconciled',
  observed_at:new Date(+now).toISOString(),historical_observed_at:historical.observed_at,recent_observed_at:recent.observed_at,
  historical_rows:localIds.size,metadata_matches:states.unique_metadata_match,
  historical_review_required:localIds.size-states.unique_metadata_match,match_states:states,
  recent_provider_messages:ids.size,recent_outbound:outbound,recent_inbound:inbound,
  recent_fresh_for_review:+now-Date.parse(recent.observed_at)<=3600000,
  historical_contact_clearance:false,full_history_confirmed:false,exact_body_verified:false,
  verified_customer_outreach:null,verified_cash_usd:null,payment_verified:false,
  signed_coverage_verified:false,shared_authority_verified:false,send_authority:false,
  external_effects_authorized:false,review_only:true};
}
function privateRead(file,root){
 if(typeof file!=='string'||!path.isAbsolute(file)||path.normalize(file)!==file||!path.isAbsolute(root)||fs.realpathSync(root)!==root||!file.startsWith(root+path.sep)||fs.realpathSync(path.dirname(file))!==path.dirname(file))fail();
 for(const d of [root,path.dirname(file)]){
  const s=fs.lstatSync(d);if(!s.isDirectory()||s.uid!==process.getuid()||(s.mode&0o077))fail();
 }
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{const s=fs.fstatSync(fd);if(!s.isFile()||s.uid!==process.getuid()||s.nlink!==1||(s.mode&0o077)||s.size>16000000)fail();const bytes=fs.readFileSync(fd);return {value:JSON.parse(bytes),fingerprint:sha(bytes)};}
 finally{fs.closeSync(fd)}
}
export function readCommercialContinuity({root,historicalFile,recentFile,now=new Date()}={}){
 const h=privateRead(historicalFile,root),r=privateRead(recentFile,root);
 return {...projectCommercialContinuity({historical:h.value,recent:r.value,now}),
   source_fingerprints:{historical:h.fingerprint,recent:r.fingerprint}};
}
export function commercialContinuityPulse({enabled=false,root,historicalFile,recentFile,now=new Date()}={}){
 if(!enabled)return {summary:{state:'not_admitted',send_authority:false,payment_verified:false},candidates:[]};
 let summary;
 try{summary=readCommercialContinuity({root,historicalFile,recentFile,now});}
 catch{summary={state:'commercial_continuity_binding_or_evidence_hold',send_authority:false,payment_verified:false,full_history_confirmed:false};}
 return {summary,candidates:[{work_key:'commercial-continuity:shared-authority-review',lane_key:'revenue',priority:1,
 action:summary.state==='partial_history_reconciled'?'resolve_historical_matches_and_qualify_canonical_contact_coverage':'recover_existing_private_commercial_evidence_binding',
 authority:'systemia_operator_review_required',execution_authorized:false,outreach_authorized:false,application_authorized:false,payment_verified:false}]};
}
