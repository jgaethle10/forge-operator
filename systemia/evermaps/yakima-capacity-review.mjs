import { createHash } from 'node:crypto';
import { matchOpportunities } from '../opportunity-fabric/engine.mjs';

// Internal review consumer, not a directory or a new matching engine.
// An authorized caller must supply already approved metadata from the existing
// Opportunity Fabric. These fields are declarations, not authentication.
export function reviewYakimaCapacity({have=[],need=[],candidates=[],asOf}={}){
 const now=Date.parse(asOf);
 if(typeof asOf!=='string'||!Number.isFinite(now))throw Error('explicit_as_of_required');
 const tags=v=>{
  if(!Array.isArray(v)||v.length>20||v.some(x=>typeof x!=='string'||!x.trim()||x.length>80||/@|\d{5,}|\b\d{3}[- .]\d{3}[- .]\d{4}\b/.test(x)))throw Error('bounded_safe_tags_required');
  return [...new Set(v.map(x=>x.trim().toLowerCase()))];
 };
 const offers=tags(have),needs=tags(need);
 if(!offers.length&&!needs.length)throw Error('have_or_need_required');
 if(!Array.isArray(candidates)||candidates.length>100)throw Error('bounded_candidate_set_required');
 const result={schema:'evercraft.evermaps.yakima-capacity-review.v1',as_of:new Date(now).toISOString(),
  scope:'internal_review_only',source_authentication_verified:false,availability_verified:false,
  publication_authorized:false,outreach_authorized:false,payment_authorized:false,
  protected_material_disclosed:false,unmatched_needs:[...needs],matches:[]};
 const seen=new Set(),duplicates=new Set();
 for(const c of candidates){
  const id=c?.listing?.listing_id;
  if(typeof id==='string'){if(seen.has(id))duplicates.add(id);seen.add(id);}
 }
 // Scope the engine pair identifier to canonical request tags, not a universal placeholder.
 const queryId='review-query:'+createHash('sha256').update(JSON.stringify({have:[...offers].sort(),need:[...needs].sort()})).digest('hex');
 const query={listing_id:queryId,owner_id:'review-query',title:'Review query',offers,needs,geography:{city:'Yakima',region:'Washington',country:'US'}};
 const met=new Set();
 for(const c of candidates){
  const l=c?.listing,stamp=Date.parse(c?.reviewed_at),expiry=Date.parse(c?.expires_at);
  if(c?.routing_consent!=='approved_safe_metadata'||c.record_state!=='active'||c.do_not_contact!==false||
     c.availability!=='available'||!Number.isFinite(stamp)||stamp>now||now-stamp>7*86400000||
     !Number.isFinite(expiry)||expiry<=now||expiry<stamp||
     !l||l.schema!=='evercraft.opportunity-fabric.public-listing.v1'||
     typeof l.listing_id!=='string'||!/^[-a-zA-Z0-9_:]{1,180}$/.test(l.listing_id)||(l.listing_id==='review-query'||l.listing_id.startsWith('review-query:'))||duplicates.has(l.listing_id)||
     typeof l.owner_id!=='string'||!/^[-a-zA-Z0-9_:]{1,180}$/.test(l.owner_id)||l.owner_id==='review-query'||
     l.protected_material_disclosed!==false||l.geography?.city!=='Yakima'||l.geography?.region!=='Washington'||l.geography?.country!=='US')continue;
  let o,n,cap;
  try{o=tags(l.offers);n=tags(l.needs);cap=tags(l.capabilities);}catch{continue;}
  const safe={listing_id:l.listing_id,owner_id:l.owner_id,title:'Approved metadata candidate',offers:o,needs:n,capabilities:cap,geography:query.geography};
  const hit=matchOpportunities([query,safe],{minimum_score:20})[0];
  if(!hit)continue;
  const fulfilled=[...new Set([...hit.evidence.b_offers_to_a_needs,...hit.evidence.capability_fit.filter(x=>needs.includes(x))])];
  const useful=hit.evidence.a_offers_to_b_needs;
  if(!fulfilled.length&&!useful.length)continue;
  fulfilled.forEach(x=>met.add(x));
  // Only query-side overlap and opaque engine match receipt; no candidate
  // titles, owner IDs, raw metadata or contact information in this projection.
  result.matches.push({match_id:hit.match_id,score:hit.score,requested_capabilities:fulfilled,offered_capabilities:useful,
    state:'candidate_requires_protected_connection_and_review'});
 }
 result.matches.sort((a,b)=>b.score-a.score||a.match_id.localeCompare(b.match_id));
 result.unmatched_needs=needs.filter(x=>!met.has(x));
 return result;
}
