// FIELD-001: bounded manual evidence intake for existing global scout.
// No network, filesystem mutations, scheduling, or authorization.
import {createHash} from 'node:crypto';
const hash=s=>createHash('sha256').update(s).digest('hex');
const DAY=86400000;
const categories=new Set(['contractor_intake','contractor_listing','career_listing','platform_onboarding','public_record_research']);
const listings=new Set(['contractor_listing','career_listing']);
const modes=new Set(['remote_media','remote_media_or_field','local_field','remote_research']);
const states=new Set(['open_on_review','intake_on_review','reference_only','closed','unavailable']);
const text=(s,min,max)=>typeof s==='string'&&s.trim().length>=min&&s.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s);
const date=s=>{
 if(typeof s!=='string'||!/^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(s))return NaN;
 const n=Date.parse(s);
 return Number.isFinite(n)&&new Date(n).toISOString()===s?n:NaN;
};
function approvedRegistry(registry){
 if(registry?.schema!=='evercraft.kaidance.global-opportunity-sources.v1'||registry.heartbeat_seconds!==300||
 registry.outreach_authorized!==false||registry.payment_authorized!==false||registry.deployment_authorized!==false||
 !Array.isArray(registry.future_sources_review_only))throw Error('field_registry_invalid');
 const map=new Map();
 for(const s of registry.future_sources_review_only.filter(x=>x?.mission==='FIELD-001')){
  const u=new URL(s.url);
  if(u.protocol!=='https:'||u.username||u.password||u.hash||u.port||map.has(s.url)||
    s.status!=='human_source_review_only'||s.connector_implemented!==false||
    s.qualified_buyer!==false||s.outreach_authorized!==false||s.application_authorized!==false||
    s.payment_verified!==false||!categories.has(s.category)||!modes.has(s.fulfillment))
   throw Error('field_source_invalid');
  map.set(s.url,s);
 }
 return map;
}
export function reviewFieldEvidence({registry,observations,now=new Date()}={}){
 const clock=+new Date(now);
 if(!Number.isFinite(clock)||!Array.isArray(observations)||observations.length>100)throw Error('field_input_invalid');
 const sources=approvedRegistry(registry);
 const newest=new Map(),ambiguous=new Set(),rejected=[];
 for(const o of observations){
  const s=sources.get(o?.source_url);
  const at=date(o?.reviewed_at);
  if(!s||!Number.isFinite(at)||at>clock||!states.has(o.status)||
    !text(o.source_excerpt,12,16000)||!text(o.evidence_ref,8,512)){
   rejected.push({reason:'invalid_or_unapproved_observation'});continue;
  }
  const key='field:'+hash(s.url).slice(0,32);
  const signature=hash(JSON.stringify([o.status,o.source_excerpt,o.evidence_ref,o.reviewed_at]));
  const old=newest.get(key);
  if(!old||at>old.at){newest.set(key,{s,o,at,key,signature});ambiguous.delete(key);}
  else if(at===old.at&&old.signature!==signature){ambiguous.add(key);}
 }
 // A malformed observation for an allowlisted source cannot be used to assert closure.
 // Fail the entire batch closed rather than relying on an older valid observation.
 const candidates=[],held=[];
 for(const {s,o,at,key,signature} of newest.values()){
  const reason=rejected.length?'batch_contains_invalid_evidence':ambiguous.has(key)?'conflicting_same_time_evidence':
   clock-at>3*DAY?'stale_evidence':['closed','unavailable'].includes(o.status)?o.status:
   s.category==='public_record_research'||o.status==='reference_only'?'reference_not_demand':
   listings.has(s.category)&&o.status!=='open_on_review'?'listing_status_unverified':
   !listings.has(s.category)&&o.status!=='intake_on_review'?'intake_status_unverified':null;
  if(reason){held.push({work_key:key,source_url:s.url,reason});continue;}
  candidates.push({work_key:key,source_url:s.url,title:s.name,category:s.category,fulfillment:s.fulfillment,
   reviewed_at:o.reviewed_at,source_status:o.status,source_excerpt:o.source_excerpt,evidence_ref:o.evidence_ref,
   evidence_hash:'sha256:'+signature,source_claims_live:false,source_excerpt_is_untrusted:true,
   qualification:s.category==='career_listing'?'career_terms_review_only':'contractor_or_platform_review_only',buyer_verified:false,eligibility_verified:false,
   fulfillment_verified:false,deadline_at:null,rate_usd:null,revenue_usd:null,
   outreach_authorized:false,application_authorized:false,execution_authorized:false,payment_verified:false,
   next_action:'Verify current opening, required skills, asset rights, contractor eligibility, payment terms and owner approval.'});
 }
 candidates.sort((a,b)=>Number(b.fulfillment==='remote_media')-Number(a.fulfillment==='remote_media')||
  Number(b.fulfillment==='remote_media_or_field')-Number(a.fulfillment==='remote_media_or_field')||
  a.work_key.localeCompare(b.work_key));
 return {schema:'evercraft.field-intelligence.review.v1',observed_at:new Date(clock).toISOString(),
  source_method:'manual_evidence_intake_not_live_fetch',scanned:observations.length,registered_sources:sources.size,
  candidates,held,rejected,qualified_buyers:0,verified_sales:0,earned_revenue_usd:0,
  execution_authorized:false,outreach_authorized:false};
}
