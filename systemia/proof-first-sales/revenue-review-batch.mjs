// One-shot review batch for the EXISTING private discovery checkpoint.
// No scheduler, network, CRM mutation, sending, application, or payment authority.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {readPrivateCheckpoint} from './kaidance-revenue-pulse.mjs';
import {reviewCheckpoint} from './checkpoint-portfolio-review.mjs';
import {buildScopedPortfolio} from '../saban/revenue-swarm.mjs';
const workKey=s=>'commercial-demand:'+createHash('sha256').update(s).digest('hex').slice(0,24);
const validKey=s=>typeof s==='string'&&/^commercial-demand:[a-f0-9]{24}$/.test(s);
export function buildRevenueReviewBatch(report,{reviewedKeys=[],limit=400}={}){
 if(report?.schema!=='evercraft.systemia.checkpoint-portfolio-review.v1'||report.review_only!==true||report.external_effects_authorized!==false||!Array.isArray(report.rows)||report.rows.length>1000||
 !Number.isInteger(limit)||limit<1||limit>400||!Array.isArray(reviewedKeys)||reviewedKeys.length>20000||reviewedKeys.some(k=>!validKey(k)))throw Error('invalid_review_batch');
 const prior=new Set(reviewedKeys),seen=new Set(),rows=[];
 let held=0,alreadyReviewed=0;
 for(const r of report.rows){
  if(typeof r?.prospect_key!=='string'||!r.prospect_key||r.contact_authorized!==false||r.checkout_authorized!==false||r.paid_order_confirmed!==false||r.deadline_evidence?.original_deadline_verified!==false||!Number.isFinite(Date.parse(r.deadline_at))||!Array.isArray(r.hypotheses)){held++;continue;}
  let url;try{url=new URL(r.source_ref);if(url.protocol!=='https:'||url.username||url.password)throw Error('source');}catch{held++;continue;}
  const key=workKey(r.prospect_key);
  if(seen.has(key))throw Error('duplicate_checkpoint_identity');
  seen.add(key);
  if(prior.has(key)){alreadyReviewed++;continue;}
  const offerKeys=[...new Set(r.hypotheses.map(h=>h.key).filter(k=>typeof k==='string'&&k.length<=128))];
  rows.push({work_key:key,source_ref:url.href,deadline_at:r.deadline_at,offer_keys:offerKeys,parts_priority:r.parts_source_clue===true||offerKeys.some(k=>k.startsWith('findmypart-')),action:offerKeys.length?'verify_original_notice_and_scope':'review_original_notice',execution_authorized:false,outreach_authorized:false,application_authorized:false,payment_verified:false});
 }
 rows.sort((a,b)=>Number(b.parts_priority)-Number(a.parts_priority)||Number(!a.offer_keys.length)-Number(!b.offer_keys.length)||Date.parse(a.deadline_at)-Date.parse(b.deadline_at)||a.work_key.localeCompare(b.work_key));
 const selected=rows.slice(0,limit);
 return {schema:'evercraft.systemia.revenue-review-batch.v1',observed_at:report.observed_at,source_rows:report.rows.length,already_reviewed:alreadyReviewed,held,eligible_unreviewed:rows.length,selected:selected.length,remaining:rows.length-selected.length,coverage_complete:false,review_only:true,external_effects_authorized:false,candidates:selected};
}
export function reviewPrivateRevenueBatch({directory,root,reviewedKeys=[],limit=400,now=new Date()}){
 const read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8'));
 const portfolio=buildScopedPortfolio({catalog:read('public/.well-known/evercraft-machine-catalog.json'),registry:read('registry/catalog.json')});
 const report=reviewCheckpoint(readPrivateCheckpoint(directory),{portfolio,painIndex:read('public/.well-known/evercraft-pain-index.json'),now});
 return buildRevenueReviewBatch(report,{reviewedKeys,limit});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const directory=process.argv[2];
 if(!directory||process.argv.length>3)throw Error('usage: absolute_private_checkpoint_directory');
 const root=fileURLToPath(new URL('../../',import.meta.url));
 process.stdout.write(JSON.stringify(reviewPrivateRevenueBatch({directory,root}),null,2)+'\n');
}
