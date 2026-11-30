import fs from 'node:fs';
import path from 'node:path';
const allowedKinds=new Set(['buyer_problem_report','competing_offer','merchant_terms','supplier_quote','trend_measurement','educational_guidance']);
const denied={dispatch_authorized:false,publication_authorized:false,spend_authorized:false,checkout_authorized:false};
export function assessNicheEvidence(seeds,evidence,now=new Date()){
 if(seeds?.schema!=='evercraft.microcommerce.niche-seeds.v1'||!Array.isArray(seeds.niches)||seeds.niches.length>256||
 evidence?.schema!=='evercraft.microcommerce.niche-observations.v1'||!Array.isArray(evidence.observations)||evidence.observations.length>1024||!Number.isFinite(now.getTime()))throw Error('invalid_evidence_input');
 const groups=new Map(seeds.niches.map(n=>[n.id,[]])),seen=new Set();
 for(const o of evidence.observations){
  if(!groups.has(o.niche_id)||!allowedKinds.has(o.kind)||typeof o.observation!=='string'||!o.observation.trim()||o.observation.length>700||
 o.demand_volume!==null||o.verified_sales!==null||!/^\d{4}-\d{2}-\d{2}$/.test(o.observed_on))throw Error('invalid_observation');
  const url=new URL(o.url),age=now.getTime()-Date.parse(o.observed_on);
  if(url.protocol!=='https:'||url.username||url.password||!Number.isFinite(age)||age<0)throw Error('invalid_observation_source');
  const key=o.niche_id+'|'+url.href;if(seen.has(key))throw Error('duplicate_observation');seen.add(key);
  groups.get(o.niche_id).push({...o,age,host:url.hostname.replace(/^www\./,'')});
 }
 const rows=seeds.niches.map(n=>{
  const observations=groups.get(n.id),fresh=observations.filter(o=>o.age<=7*86400000);
  const kinds=new Set(fresh.map(o=>o.kind));
  const domains=new Set(fresh.map(o=>o.host));
  const next_action=!fresh.length?'collect_dated_public_observations':
   !kinds.has('buyer_problem_report')&&!kinds.has('trend_measurement')?'seek_independent_buyer_problem_or_measured_demand':
   !kinds.has('competing_offer')?'compare_existing_alternatives':
   n.lane==='dropship'?'obtain_exact_wholesale_quote_and_channel_permission':
   n.lane==='affiliate'?'verify_merchant_enrollment_and_tracking_rights':
   n.lane==='print-on-demand'?'verify_original_art_and_funded_fulfillment_quote':
   'validate_differentiation_and_buyer_willingness_to_pay';
  return {id:n.id,lane:n.lane,observations:observations.length,fresh_observations:fresh.length,distinct_hosts:domains.size,
   kinds:[...kinds].sort(),stage:fresh.length?'observed_not_qualified':observations.length?'refresh_required':'unobserved',
   next_action,demand_verified:false,actual_margin_cents:null,...denied};
 });
 return {schema:'evercraft.microcommerce.niche-evidence-review.v1',status:'source_review_only',niche_count:rows.length,
  observed_niches:rows.filter(r=>r.observations>0).length,fresh_observed_niches:rows.filter(r=>r.fresh_observations>0).length,
  observation_count:seen.size,rows,actual_revenue_cents:null,...denied};
}
export function readNicheEvidence(root,now=new Date()){
 try{
 const base=path.join(root,'systemia/microcommerce');
 return assessNicheEvidence(JSON.parse(fs.readFileSync(path.join(base,'niche-seeds.v1.json'),'utf8')),JSON.parse(fs.readFileSync(path.join(base,'niche-observations.v1.json'),'utf8')),now);
 }catch{return {status:'niche_evidence_held',niche_count:null,observed_niches:null,fresh_observed_niches:null,observation_count:null,rows:[],actual_revenue_cents:null,...denied}}
}
