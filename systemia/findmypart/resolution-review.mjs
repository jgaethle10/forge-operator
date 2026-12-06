// Independent owned decision support. A review plan is not a resolved part.
const REQUIREMENTS=Object.freeze({
 original:['exact_part_identity','equipment_fitment','current_supplier_availability'],
 interchange:['documented_cross_reference','equipment_fitment','current_supplier_availability'],
 salvage:['donor_identity','equipment_fitment','condition_inspection','current_supplier_availability'],
 cad_fabrication:['functional_requirements','dimensioned_geometry','material_and_load_review','manufacturing_validation'],
 repair:['failure_diagnosis','repair_method_validation','functional_test'],
 engineered_substitute:['functional_requirements','interface_compatibility','material_and_load_review','engineering_validation']
});
export function planResolutionReview(recovery){
 if(recovery?.schema!=='evercraft.findmypart.recovery-case.v1'||!Array.isArray(recovery.tracks))throw Error('invalid_recovery_case');
 const order=Object.keys(REQUIREMENTS);
 if(recovery.tracks.length!==order.length||order.some(type=>recovery.tracks.filter(t=>t?.type===type).length!==1))throw Error('invalid_resolution_tracks');
 const identitySupplied=recovery.identity_review?.state==='identity_fields_supplied_unverified';
 const safetyHold=recovery.safety?.review_required!==false;
 const routes=order.map(type=>{
  const track=recovery.tracks.find(t=>t.type===type);
  if(!Array.isArray(track.candidates)||track.candidates.length>40)throw Error('invalid_resolution_candidates');
  const requirements=[...REQUIREMENTS[type]];
  if(safetyHold)requirements.push('qualified_safety_review');
  return {track:type,lead_count:track.candidates.length,
   state:safetyHold?'safety_review_required':!identitySupplied?'identity_review_required':track.candidates.length?'candidate_evidence_review':'research_needed',
   required_review:requirements,search_exhausted:false,fitment_verified:false,execution_authorized:false};
 });
 return {schema:'evercraft.findmypart.resolution-review.v1',routes,
  next_action:safetyHold?'qualified_safety_review':!identitySupplied?'collect_identity_evidence':routes.some(r=>r.lead_count)?'review_candidate_evidence':'research_original_and_alternative_routes',
  resolved:false,purchase_authorized:false,fabrication_authorized:false,publication_authorized:false};
}
// This statistic describes supplied, explicitly reviewed order outcomes only.
// It is not a vendor's global reputation or a probability of future fulfillment.
export function summarizeVendorOutcomes({vendorKey,outcomes,coverageReviewed=false}={}){
 const validKey=x=>typeof x==='string'&&/^[A-Za-z0-9:_-]{1,100}$/.test(x);
 if(!validKey(vendorKey)||!Array.isArray(outcomes)||outcomes.length>10000)throw Error('invalid_vendor_review');
 const ids=new Set();let delivered=0,failed=0,unresolved=0;
 for(const row of outcomes){
  if(!row||row.vendor_key!==vendorKey||!validKey(row.order_key)||ids.has(row.order_key)||!['delivered_as_ordered','failed','unresolved'].includes(row.outcome))throw Error('invalid_or_duplicate_vendor_outcome');
  ids.add(row.order_key);
  if(row.outcome==='delivered_as_ordered')delivered++;
  else if(row.outcome==='failed')failed++;
  else unresolved++;
 }
 const n=delivered+failed;
 // Do not infer a rate from missing coverage, zero completed orders or pending orders.
 const rate=coverageReviewed===true&&n>0?delivered/n:null;
 const z=1.959963984540054;
 const lower=rate===null?null:Math.max(0,(rate+z*z/(2*n)-z*Math.sqrt((rate*(1-rate)+z*z/(4*n))/n))/(1+z*z/n));
 return {schema:'evercraft.findmypart.vendor-outcome-summary.v1',vendor_key:vendorKey,coverage_reviewed:coverageReviewed===true,
  delivered_as_ordered:delivered,failed,unresolved,completed_outcomes:n,observed_success_rate:rate,wilson_lower_95:lower,
  independent_verification:false,purchase_authorized:false};
}
