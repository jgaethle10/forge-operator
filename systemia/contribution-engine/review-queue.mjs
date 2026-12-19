import {createHash} from 'node:crypto';
import {classifyContribution} from './qualification.mjs';
const keyPattern=/^https:\/\/github\.com\/([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)\/issues\/([1-9][0-9]*)\/?$/;
const digest=x=>'sha256:'+createHash('sha256').update(JSON.stringify(x)).digest('hex');
// Pure projection for existing Systemia review. No polling, I/O, admission or settlement.
export function projectContributionQueue(rows,{now=Date.now()}={}) {
 if(!Number.isFinite(now)||!Array.isArray(rows)||rows.length>200) throw Error('invalid_contribution_input');
 const groups=new Map(); let rejected=0;
 for(const row of rows){
  const m=typeof row?.sourceUrl==='string'&&keyPattern.exec(row.sourceUrl);
  if(!m){rejected++;continue;}
  const key=`contribution:github:${m[1].toLowerCase()}/${m[2].toLowerCase()}#${m[3]}`;
  const list=groups.get(key)||[];list.push(row);groups.set(key,list);
 }
 const candidates=[],held=[];
 for(const [work_key,list] of groups){
  const row=list[0]; const result=classifyContribution(row,now);
  const reasons=[...result.reasons];
  if(list.length!==1)reasons.push('duplicate_requires_reconciliation');
  if(!/^sha256:[a-f0-9]{64}$/.test(row.evidenceRef??''))reasons.push('evidence_reference_missing');
  if(reasons.length){held.push({work_key,reasons});continue;}
  candidates.push({work_key,source_url:row.sourceUrl,evidence_ref:row.evidenceRef,amount_minor:row.amountMinor,currency:row.currency,next_action:'verify_authoritative_evidence_and_review_scope',authority:'systemia_operator_review_required',dispatch_authorized:false,outreach_authorized:false,payment_verified:false});
 }
 candidates.sort((a,b)=>a.work_key.localeCompare(b.work_key));held.sort((a,b)=>a.work_key.localeCompare(b.work_key));
 const report={schema:'evercraft.contribution.review-queue.v1',observed_at:new Date(now).toISOString(),execution_authorized:false,candidates,held,rejected};
 return {...report,receipt_hash:digest(report)};
}
