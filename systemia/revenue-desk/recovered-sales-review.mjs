// Independent, read-only review adapter. Never writes CRM state or grants authority.
// Inputs must be private, owner-reviewed projections of existing Revenue Desk records.
const states = new Set(['new','researching','draft','sent','replied','negotiating','won','lost']);
const kinds = new Set(['sent','reply','accepted','payment_verified','refund','opt_out']);
const key = v => typeof v === 'string' && /^[a-zA-Z0-9:_-]{1,128}$/.test(v);
const timestamp = v => typeof v === 'string' && Number.isFinite(Date.parse(v));
const flags = {send_authorized:false,payment_authorized:false,crm_mutation_authorized:false,fulfillment_authorized:false};
export function reviewSalesOutcomes({opportunities,receipts,now,coverageReviewed=false}) {
  if (!Array.isArray(opportunities)||!Array.isArray(receipts)||!timestamp(now)) throw Error('invalid_input');
  const ids=new Set(), seen=new Set(), organizations=new Set();
  for(const o of opportunities){
    if(!o||!key(o.opportunity_key)||!key(o.organization_key)||!key(o.offer_key)||!states.has(o.stage)||ids.has(o.opportunity_key)) throw Error('invalid_or_duplicate_opportunity');
    ids.add(o.opportunity_key); organizations.add(o.organization_key);
  }
  for(const r of receipts){
    if(!r||!key(r.receipt_key)||!key(r.organization_key)||!kinds.has(r.kind)||!timestamp(r.occurred_at)||Date.parse(r.occurred_at)>Date.parse(now)||seen.has(r.receipt_key)||!organizations.has(r.organization_key)) throw Error('invalid_or_duplicate_receipt');
    seen.add(r.receipt_key);
    if(r.kind!=='opt_out'&&(!key(r.opportunity_key)||!key(r.offer_key)||!ids.has(r.opportunity_key))) throw Error('unbound_receipt');
    if(r.kind!=='opt_out'){
      const o=opportunities.find(x=>x.opportunity_key===r.opportunity_key);
      if(o.organization_key!==r.organization_key||o.offer_key!==r.offer_key) throw Error('receipt_scope_mismatch');
    }
  }
  const rows=opportunities.map(o=>{
    const own=receipts.filter(r=>r.opportunity_key===o.opportunity_key&&r.kind!=='opt_out');
    const has=k=>own.some(r=>r.kind===k);
    const orgOptOut=receipts.some(r=>r.organization_key===o.organization_key&&r.kind==='opt_out');
    let action='review_proof_and_scope';
    if(!coverageReviewed) action='hold_unknown_history';
    else if(o.opted_out===true||orgOptOut) action='hold_organization_opt_out';
    else if(o.unfulfilled_commitment===true) action='review_existing_fulfillment';
    else if(has('refund')) action='review_refund_and_entitlement';
    else if(has('payment_verified')) action='review_provider_payment_evidence';
    else if(o.stage==='won') action='review_existing_fulfillment';
    else if(o.stage==='lost') action='hold_lost_opportunity';
    else if(has('accepted')) action='review_accepted_scope';
    else if(has('reply')||['replied','negotiating'].includes(o.stage)) action='review_buyer_response';
    else if(has('sent')||o.stage==='sent') action='hold_prior_contact';
    else if(!timestamp(o.source_checked_at)||Date.parse(o.source_checked_at)>Date.parse(now)||Date.parse(now)-Date.parse(o.source_checked_at)>7*86400000) action='refresh_source_evidence';
    return {opportunity_key:o.opportunity_key,offer_key:o.offer_key,action,receipt_count:own.length,...flags};
  });
  return {schema:'evercraft.revenue-desk.hudson-review.v1',coverage_reviewed:coverageReviewed===true,rows,...flags,provider_payment_independently_verified:false};
}
