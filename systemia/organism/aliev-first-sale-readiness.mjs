// Pure, read-only AliEV first-sale diagnostic. No services, contacts, or Stripe writes.
// An archived buyer-door exclusion is not a standing legal hold after the
// founder's explicit December 5, 2026 correction.
export const ALIEV_PUBLIC_ID='aliev-site-opportunity-snapshot-v1';

const list=(v)=>Array.isArray(v)?v:[];

export function assessAliEvFirstSale({
 machineCatalog={},buyerDoors={},humanHandoffs={},commercialDirection={},
 stripeInventory=null
}={}){
 const product=list(machineCatalog.offers).find(x=>x?.public_id===ALIEV_PUBLIC_ID)||null;
 const oldMarker=list(buyerDoors.excluded).some(x=>
   /aliev/i.test(String(x?.product||''))&&
   /legal hold|no new ev commercial/i.test(String(x?.reason||'')))||
   /legal hold/i.test(String(humanHandoffs?.exclusions?.[ALIEV_PUBLIC_ID]||''));
 const founderConfirmedNoHold=
   commercialDirection?.schema==='evercraft.aliev.commercial-direction.v1' &&
   commercialDirection?.founder_direction==='no_aliev_legal_hold' &&
   commercialDirection?.commercial_sales_may_proceed===true;
 const products=list(stripeInventory?.products);
 const pilot=products.find(p=>p?.active===true&&
   /AliEV Qualified Opportunity Pack/i.test(String(p.name||''))&&
   p.currency==='usd' && p.unit_amount===25000) || null;
 const matchingLinks=pilot ? list(stripeInventory?.payment_links).filter(link=>
   link?.active===true &&
   ((typeof pilot.price_id==='string'&&link.price_id===pilot.price_id)||
    (typeof pilot.product_id==='string'&&link.product_id===pilot.product_id)) &&
   /^https:\/\//i.test(String(link.url||''))) : [];
 const reasons=[];
 if(oldMarker) reasons.push('historical_buyer_catalog_hold_annotation_is_stale');
 if(!founderConfirmedNoHold) reasons.push('current_founder_commercial_direction_unverified');
 if(!pilot) reasons.push('existing_250_stripe_pilot_not_verified_in_this_run');
 if(matchingLinks.length===0) reasons.push('no_verified_matching_active_250_payment_link');
 const status=!founderConfirmedNoHold?'CURRENT_DIRECTION_NOT_VERIFIED':
   !pilot?'STRIPE_PILOT_VERIFICATION_PENDING':
   matchingLinks.length===0?'PAYMENT_LINK_SETUP_PENDING':
   'FIRST_CUSTOMER_CONVERSION_PENDING';
 return {
   schema:'evercraft.aliev.first-sale-readiness.v2',
   public_id:ALIEV_PUBLIC_ID,
   status,
   commercial_sales_permitted:founderConfirmedNoHold,
   legal_hold_active:founderConfirmedNoHold ? false : null,
   historical_hold_text_present:oldMarker,
   public_catalog_sell_now:product?.commercial_state==='sell_now',
   provider_250_pilot_found:pilot!==null,
   verified_active_250_link_count:matchingLinks.length,
   checkout_link_ready:founderConfirmedNoHold&&matchingLinks.length>0,
   buyer_qualified:false,
   payment_settled:false,
   delivery_verified:false,
   external_contacts_sent:0,
   live_links_created:0,
   production_modified:false,
   reasons,
   next_action:!founderConfirmedNoHold?
      'Record founder commercial direction in current governance before proceeding.' :
      !pilot?'Read existing live Systemia Forge Stripe pilot product and $250 price.' :
      matchingLinks.length===0?
      'Verify sales-tax treatment and scope, then connect existing $250 Stripe price to one buyer-confirmed checkout.' :
      'Qualify first actual buyer and verify provider-settled payment and fulfillment.'
 };
}

// Intentionally no provider calls, no write side effects.
if(process.argv[1] &&
   (await import('node:url')).fileURLToPath(import.meta.url)===
   (await import('node:path')).resolve(process.argv[1])){
 const fs=await import('node:fs');
 const path=await import('node:path');
 const read=(p)=>JSON.parse(fs.readFileSync(path.resolve(p),'utf8'));
 console.log(JSON.stringify(assessAliEvFirstSale({
   machineCatalog:read('public/.well-known/evercraft-machine-catalog.json'),
   buyerDoors:read('public/.well-known/evercraft-payments-buyer-doors.json'),
   humanHandoffs:read('public/.well-known/evercraft-fabric-human-buyer-handoffs.json'),
   commercialDirection:read('governance/aliev-current-commercial-direction.v1.json')
 }),null,2));
}
