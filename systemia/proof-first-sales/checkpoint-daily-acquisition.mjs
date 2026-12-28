// Read-only bridge: existing checkpoint review -> daily throughput counter.
// Count completed scope screenings, not queue entries, buyers, or paid demand.
import {createHash} from 'node:crypto';
import {reviewDailyAcquisition} from './daily-acquisition-review.mjs';
const stamp=s=>typeof s==='string'&&/(Z|[+-]\d\d:\d\d)$/.test(s)&&Number.isFinite(Date.parse(s));
export function projectCheckpointDailyAcquisition(report,{day,timeZone='America/Los_Angeles'}={}){
 if(report?.schema!=='evercraft.systemia.checkpoint-portfolio-review.v1'||report.review_only!==true||report.external_effects_authorized!==false||!stamp(report.observed_at)||!Array.isArray(report.rows)||report.rows.length>1000||report.counts?.processed!==report.rows.length)throw Error('invalid_checkpoint_review');
 const seen=new Set(),records=[];let held=0;
 for(const row of report.rows){
  if(typeof row?.prospect_key!=='string'||!row.prospect_key||seen.has(row.prospect_key))throw Error('invalid_or_duplicate_checkpoint_identity');
  seen.add(row.prospect_key);
  if(row.contact_authorized!==false||row.checkout_authorized!==false||row.paid_order_confirmed!==false||row.deadline_evidence?.original_deadline_verified!==false||!stamp(row.deadline_at)||Date.parse(row.deadline_at)<=Date.parse(report.observed_at)||!Array.isArray(row.hypotheses)){held++;continue;}
  let url;try{url=new URL(row.source_ref);if(url.protocol!=='https:'||url.username||url.password)throw Error('source');}catch{held++;continue;}
  records.push({opportunity_key:'commercial-demand:'+createHash('sha256').update(row.prospect_key).digest('hex').slice(0,24),lane:'buyer_request',screened_at:report.observed_at,source_url:url.href,screened:true,offer_fit:row.hypotheses.length>0,route_verified:false,identity_verified:false,channel_rules_reviewed:false});
 }
 const daily=reviewDailyAcquisition({day,timeZone,records});
 return {schema:'evercraft.systemia.checkpoint-daily-acquisition.v1',checkpoint_processed:report.rows.length,projection_held:held,daily,cross_day_reconciled:false,review_only:true,external_effects_authorized:false};
}
