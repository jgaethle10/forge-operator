// Existing owner-private heartbeat readback. Only allowlisted aggregate fields
// cross the Home boundary. Never return the raw report, private paths or IDs.
import fs from 'node:fs';
import path from 'node:path';
const n=x=>Number.isSafeInteger(x)&&x>=0;
const stamp=x=>typeof x==='string'&&Number.isFinite(Date.parse(x));
const hold=()=>({commercial_continuity:{state:'private_heartbeat_evidence_held',send_authority:false,payment_verified:false}});
function read(dir,name){
 const fd=fs.openSync(path.join(dir,name),fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{const s=fs.fstatSync(fd);if(!s.isFile()||s.uid!==process.getuid()||s.nlink!==1||(s.mode&0o077)||s.size>16000000)throw Error('private_file_hold');return JSON.parse(fs.readFileSync(fd,'utf8'))}finally{fs.closeSync(fd)}
}
export function readExecutiveCommercialContinuity({directory='',now=Date.now()}={}){
 if(!directory)return {commercial_continuity:{state:'private_heartbeat_not_bound',send_authority:false,payment_verified:false}};
 try{
  if(!Number.isFinite(now)||!path.isAbsolute(directory)||path.normalize(directory)!==directory||fs.realpathSync(directory)!==directory) return hold();
  const d=fs.lstatSync(directory);
  if(!d.isDirectory()||d.uid!==process.getuid()||(d.mode&0o077))return hold();
  const before=read(directory,'state.json'),report=read(directory,'latest.json'),after=read(directory,'state.json');
  if(before.schema!=='evercraft.kaidance.company-heartbeat-state.v1'||JSON.stringify(before)!==JSON.stringify(after)||report.schema!=='evercraft.kaidance.company-heartbeat.v1'||report.tick!==before.tick||report.observed_at!==before.observed_at||!stamp(report.observed_at)||Math.floor(Date.parse(report.observed_at)/300000)!==report.tick||Date.parse(report.observed_at)>now||now-Date.parse(report.observed_at)>900000)return hold();
  const r=report.commercial_continuity,fields=['historical_rows','metadata_matches','historical_review_required','recent_provider_messages','recent_outbound','recent_inbound'];
  if(r?.schema!=='evercraft.revenue.commercial-continuity.v1'||r.state!=='partial_history_reconciled'||r.review_only!==true||r.observed_at!==report.observed_at||!stamp(r.recent_observed_at)||!stamp(r.historical_observed_at)||[r.recent_observed_at,r.historical_observed_at].some(x=>Date.parse(x)>Date.parse(report.observed_at))||
    !['historical_contact_clearance','full_history_confirmed','exact_body_verified','payment_verified','signed_coverage_verified','shared_authority_verified','send_authority','external_effects_authorized'].every(k=>r[k]===false)||
    r.verified_customer_outreach!==null||r.verified_cash_usd!==null||!fields.every(k=>n(r[k]))||r.metadata_matches+r.historical_review_required!==r.historical_rows||r.recent_outbound+r.recent_inbound!==r.recent_provider_messages)return hold();
  return {commercial_continuity:{schema:r.schema,state:r.state,observed_at:r.observed_at,historical_observed_at:r.historical_observed_at,recent_observed_at:r.recent_observed_at,
    ...Object.fromEntries(fields.map(k=>[k,r[k]])),recent_fresh_for_review:now-Date.parse(r.recent_observed_at)<=3600000,
    verified_customer_outreach:null,verified_cash_usd:null,full_history_confirmed:false,exact_body_verified:false,shared_authority_verified:false,signed_coverage_verified:false,historical_contact_clearance:false,payment_verified:false,send_authority:false,external_effects_authorized:false,review_only:true}};
 }catch{return hold()}
}
