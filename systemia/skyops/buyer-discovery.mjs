import {createHash} from 'node:crypto';

const HTTPS=/^https:\/\//;
const SIGNALS=new Set([
 'email_reservations','phone_return_pickup','manual_capacity','manual_vehicle_tracking',
 'valet_operations','multi_location','marketplace_dependency','hotel_shuttle'
]);
function sha(value){return 'sha256:'+createHash('sha256').update(value).digest('hex')}
function fail(code){throw new Error(`skyops_buyer_${code}`)}

export function qualifySkyOpsProspect(input){
 if(!input||typeof input.name!=='string'||input.name.trim().length<2)fail('invalid_name');
 if(!HTTPS.test(input.source_url||''))fail('invalid_source_url');
 let url;
 try{url=new URL(input.source_url)}catch{fail('invalid_source_url')}
 if(url.username||url.password||url.hash)fail('unsafe_source_url');
 if(!Array.isArray(input.observed_signals)||input.observed_signals.length===0||
  input.observed_signals.some(value=>!SIGNALS.has(value)))fail('invalid_signals');
 if(typeof input.evidence_excerpt!=='string'||input.evidence_excerpt.length<20||
  input.evidence_excerpt.length>1000)fail('invalid_evidence_excerpt');
 const signals=[...new Set(input.observed_signals)].sort();
 const score=signals.reduce((sum,key)=>sum+({email_reservations:5,phone_return_pickup:4,
  manual_capacity:5,manual_vehicle_tracking:4,valet_operations:2,multi_location:2,
  marketplace_dependency:2,hotel_shuttle:1}[key]||0),0);
 return {
  schema:'evercraft.skyops.prospect-evidence.v1',
  prospect_key:'skyops-prospect:'+sha(`${input.name.trim()}\0${url.href}`).slice(7,27),
  name:input.name.trim(),source_url:url.href,observed_signals:signals,
  evidence_excerpt:input.evidence_excerpt.trim(),fit_score:score,
  qualification:score>=8?'priority_review':score>=4?'review':'low_signal',
  authority:'systemia_operator_review_required',outreach_authorized:false,
  buyer_contact_verified:false,budget_verified:false,pilot_committed:false,
  production_need_verified:false
 };
}

export function buildSkyOpsBuyerQueue(prospects,{observed_at}={}){
 const at=new Date(observed_at||Date.now());
 if(!Number.isFinite(at.getTime())||!Array.isArray(prospects))fail('invalid_queue_input');
 const qualified=prospects.map(qualifySkyOpsProspect)
  .sort((a,b)=>b.fit_score-a.fit_score||a.prospect_key.localeCompare(b.prospect_key));
 return {schema:'evercraft.skyops.buyer-review-queue.v1',observed_at:at.toISOString(),
  mission_key:'skyops-owned-rebuild-and-buyer-discovery-v1',lane_key:'revenue',
  candidates:qualified,execution_authorized:false,outreach_authorized:false,
  no_new_scheduler:true};
}
