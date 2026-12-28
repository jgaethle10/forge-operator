// Owner-approved exact URL readback; no model, redirects, credentials or publishing.
// Matching source bytes establish provenance freshness, not semantic truth.
import {createHash} from 'node:crypto';
import {assessGravityIndependentReview} from './gravity-independent-review.mjs';
const MAX=1024*1024;
const hash=s=>createHash('sha256').update(s,'utf8').digest('hex');
const HEX=/^[a-f0-9]{64}$/;
const ID=/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
function trustedUrl(v){
 try{
  const u=new URL(v);
  return typeof v==='string'&&v.length<=2048&&u.href===v&&u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&
   /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname)&&!/\.(local|internal|localhost|test|invalid|example)$/i.test(u.hostname);
 }catch{return false;}
}
async function boundedText(response){
 if(!response.ok||!response.body?.getReader||!/^\s*(?:text\/html|application\/xhtml\+xml|text\/plain)(?:\s*;|\s*$)/i.test(response.headers.get('content-type')||''))throw Error('source_response_not_admitted');
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 let bytes=0,out='';
 try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>MAX)throw Error('source_body_over_budget');out+=decoder.decode(value,{stream:true});}
  return out+decoder.decode();
 }finally{await reader.cancel().catch(()=>{});}
}
export async function readBackGravitySources({reviewInput,approvedSources=[],maxRequests=0,fetchImpl=globalThis.fetch,clock=()=>new Date()}={}){
 if(!Number.isSafeInteger(maxRequests)||maxRequests<0||maxRequests>6||!Array.isArray(approvedSources)||approvedSources.length>32)throw Error('bounded_owner_source_scope_required');
 const initial=assessGravityIndependentReview({...reviewInput,now:clock().toISOString()});
 const registry=new Map();
 for(const s of approvedSources){
  if(!trustedUrl(s?.url)||!ID.test(s.independence_family||'')||registry.has(s.url))throw Error('invalid_owner_source_scope');
  registry.set(s.url,s.independence_family);
 }
 const wanted=new Map();
 for(const claim of reviewInput.review.claims){
  for(const s of claim.sources){
   const old=wanted.get(s.url);
   if(old&&(old.capture_sha256!==s.capture_sha256||old.independence_family!==s.independence_family))throw Error('conflicting_source_revision');
   wanted.set(s.url,s);
  }
 }
 const rows=[];
 // Validate the entire scope before the first request; never fetch arbitrary
 // reviewer/model URLs. The trusted host supplies the exact approved registry.
 const authorized=[...wanted.values()].every(s=>registry.get(s.url)===s.independence_family&&HEX.test(s.capture_sha256||''));
 if(!authorized||wanted.size>maxRequests||!wanted.size){
  return {schema:'evercraft.gravity.source-readback.v1',state:'HELD_SOURCE_SCOPE_OR_CAPACITY',review_sha256:initial.review_sha256,requests:0,rows:[],claim_truth_verified:false,publication_authority:false};
 }
 let requests=0;
 for(const s of wanted.values()){
  let status='fetch_failed',actual=null;
  try{
   requests++;
   const response=await fetchImpl(s.url,{redirect:'error',signal:AbortSignal.timeout(10000),headers:{accept:'text/html, application/xhtml+xml, text/plain','user-agent':'Evercraft-Systemia-Source-Readback/1.0'}});
   const body=await boundedText(response);
   if(!body.trim())throw Error('empty_source');
   actual=hash(body);status=actual===s.capture_sha256?'exact_capture_match':'source_changed';
  }catch{}
  rows.push({source_url:s.url,independence_family:s.independence_family,expected_sha256:s.capture_sha256,actual_sha256:actual,status});
 }
 const finished=clock().toISOString();
 let current=false;
 try{
  const rechecked=assessGravityIndependentReview({...reviewInput,now:finished});
  current=rechecked.review_sha256===initial.review_sha256&&rechecked.reviewer_attestation_sha256===initial.reviewer_attestation_sha256;
 }catch{}
 const matched=current&&rows.every(s=>s.status==='exact_capture_match');
 return {schema:'evercraft.gravity.source-readback.v1',observed_at:finished,review_sha256:initial.review_sha256,reviewer_attestation_sha256:initial.reviewer_attestation_sha256,
  state:matched?'EXACT_SOURCE_BYTES_MATCH_REQUIRES_EDITORIAL_REVIEW':'HELD_CHANGED_UNAVAILABLE_OR_STALE_SOURCE',
  requests,rows,source_bytes_match:matched,independent_source_refetch_performed:requests>0,independence_semantically_verified:false,claim_truth_verified:false,goal_completion_authorized:false,publication_authority:false};
}
