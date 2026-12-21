// Clip creator HQ: pure planning boundary; no account, publisher, order or payment authority.
const ref = v => typeof v === "string" && /^[A-Za-z0-9:_./-]{1,160}$/.test(v);
const outlets = new Set(["home","journal","seasonally","community_fabric","small_business_fabric","clip","youtube","tiktok","instagram","facebook","twitch","pinterest"]);
const services = new Set(["fallen_studios","graphics_command","forensiscope","university","harbor","systemia","circles"]);
const external = new Set(["youtube","tiktok","instagram","facebook","twitch","pinterest"]);
export function planClipCreatorWorkspace({creator,asset,destinations=[],serviceRequests=[]}={}) {
  if(!ref(creator?.id)||!ref(asset?.id)||asset.creator_id!==creator.id) throw Error("creator_asset_binding_required");
  if(!Array.isArray(destinations)||destinations.length>24||!Array.isArray(serviceRequests)||serviceRequests.length>24) throw Error("invalid_request_limits");
  const keys=new Set();
  const routes=destinations.map(d=>{
    if(!outlets.has(d?.outlet)||!ref(d.account_ref)||!["creator_owned","evercraft_owned"].includes(d.account_owner)) throw Error("invalid_destination");
    const key=d.outlet+":"+d.account_ref;
    if(keys.has(key))throw Error("duplicate_destination");keys.add(key);
    const holds=[];
    if(creator.adult_verified!==true||creator.consent_recorded!==true)holds.push("creator_eligibility_hold");
    if(asset.rights_review!=="approved"||asset.original_work!==true||asset.privacy_review!=="approved")holds.push("asset_review_hold");
    if(d.publish_opt_in!==true||!ref(d.permission_ref))holds.push("destination_permission_hold");
    if(!external.has(d.outlet)&&d.account_owner!=="evercraft_owned")holds.push("owned_outlet_boundary");
    if(d.account_owner==="evercraft_owned"&&d.editorial_review!=="approved")holds.push("editorial_review_hold");
    const earnings=d.account_owner==="creator_owned"?"creator_retains_external_earnings":"eligible_only_under_separately_agreed_revenue_terms";
    return {outlet:d.outlet,account_ref:d.account_ref,account_owner:d.account_owner,state:holds.length?"held":"candidate_for_authorized_publisher",holds,earnings_policy:earnings,published:false};
  });
  const requestKeys=new Set();
  const purchases=serviceRequests.map(s=>{
    if(!services.has(s?.service)||!ref(s.request_id))throw Error("invalid_service_request");
    if(requestKeys.has(s.request_id))throw Error("duplicate_service_request");requestKeys.add(s.request_id);
    const holds=[];
    if(creator.adult_verified!==true||creator.consent_recorded!==true)holds.push("creator_eligibility_hold");
    if(s.explicit_opt_in!==true)holds.push("voluntary_purchase_required");
    if(s.funding_source!=="separate_payment")holds.push("no_automatic_earnings_deduction");
    if(!ref(s.offer_ref)||s.offer_review!=="approved"||s.capacity_review!=="approved")holds.push("offer_and_capacity_review_required");
    return {request_id:s.request_id,service:s.service,state:holds.length?"held":"candidate_for_existing_payments_quote",holds,order_created:false,charged:false,earnings_deducted:false};
  });
  return {schema:"evercraft.clip.creator-workspace.v0.1",creator_id:creator.id,asset_id:asset.id,routes,service_requests:purchases,core_access:"free_entry_proposal",paid_upgrade_required_for_earnings:false,publisher_authority:false,payouts_enabled:false,financial_authority_granted:false,input_evidence_state:"caller_asserted_not_authenticated"};
}
