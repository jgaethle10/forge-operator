// AliEV's P0 commercial readiness is a read-only assessment of existing
// first-party evidence. This is NOT a checkout, authorization, buyer, or worker.
// Keep the legal/right-to-sell gate separate from Stripe product configuration.
export const ALIEV_PUBLIC_ID='aliev-site-opportunity-snapshot-v1';

function list(value){return Array.isArray(value)?value:[];}

export function assessAliEvFirstSale({machineCatalog={},buyerDoors={},humanHandoffs={},stripeInventory=null}={}){
  const product=list(machineCatalog.offers).find(x=>x?.public_id===ALIEV_PUBLIC_ID)||null;
  const paymentHold=list(buyerDoors.excluded).some(x=>
    /aliev/i.test(String(x?.product||''))&&/hold|no new ev commercial/i.test(String(x?.reason||'')));
  const handoffHold=/hold|protect/i.test(String(humanHandoffs?.exclusions?.[ALIEV_PUBLIC_ID]||''));
  // Absence of the hold record is NOT a positive release authorization.
  const rightsCleared=false;
  const advertisedSellNow=product?.commercial_state==='sell_now'||
    /payment_ready|direct_checkout/.test(String(product?.machine_state||''));
  const exactEntries=list(stripeInventory?.products).filter(p=>
    p?.active===true && /AliEV/i.test(String(p?.name||'')));
  const pilot=exactEntries.find(p=>/Qualified Opportunity Pack/.test(String(p.name||'')) &&
    p.currency==='usd'&&p.unit_amount===25000)||null;
  const verifiedLinks=pilot ? list(stripeInventory?.payment_links).filter(link=>
    link?.active===true&&
    ((typeof pilot.price_id==='string'&&link.price_id===pilot.price_id)||
     (typeof pilot.product_id==='string'&&link.product_id===pilot.product_id))&&
    typeof link.url==='string'&&link.url.startsWith('https://')) : [];
  const reasons=[];
  if(paymentHold||handoffHold) reasons.push('legal_commercial_hold_is_explicit');
  if(!rightsCleared) reasons.push('no_authenticated_rights_clearance');
  if(advertisedSellNow&&(paymentHold||handoffHold)) reasons.push('public_sell_now_conflicts_with_legal_hold');
  if(!pilot) reasons.push('no_current_provider_verified_250_pilot_inventory');
  if(verifiedLinks.length===0) reasons.push('no_matching_verified_active_250_checkout');
  // A valid link is not a buyer or a successful settlement.
  return {
    schema:'evercraft.aliev.first-sale-readiness.v1',
    public_id:ALIEV_PUBLIC_ID,
    status:'HOLD_NOT_AUTHORIZED_TO_SELL',
    commercial_release_authorized:false,
    legal_hold_recorded:paymentHold||handoffHold,
    advertised_sell_now_conflict:advertisedSellNow&&(paymentHold||handoffHold),
    payment_product_seen:pilot!==null,
    verified_active_pilot_link_count:verifiedLinks.length,
    buyer_qualified:false,
    payment_settled:false,
    delivery_verified:false,
    external_contacts_sent:0,
    live_links_created:0,
    production_modified:false,
    reasons,
    next_action:'Reconcile AliEV/RIVET chain-of-title and founder legal hold through existing Systemia governance before allowing sale; then reverify the existing Stripe product, a correct approved hosted link, a real buyer, settlement, and fulfillment.'
  };
}

 // Read-only CLI: `node systemia/organism/aliev-first-sale-readiness.mjs`
 // No Stripe access, mail, publication, payment link creation, or side effects.
if(process.argv[1] && (await import('node:url')).fileURLToPath(import.meta.url) ===
   (await import('node:path')).resolve(process.argv[1])){
  const fs=await import('node:fs');
  const path=await import('node:path');
  const read=(relative)=>JSON.parse(fs.readFileSync(path.resolve(relative),'utf8'));
  const assessed=assessAliEvFirstSale({
    machineCatalog:read('public/.well-known/evercraft-machine-catalog.json'),
    buyerDoors:read('public/.well-known/evercraft-payments-buyer-doors.json'),
    humanHandoffs:read('public/.well-known/evercraft-fabric-human-buyer-handoffs.json')
  });
  console.log(JSON.stringify(assessed,null,2));
}
