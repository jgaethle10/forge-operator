// Current founder direction overrides stale *historical* legal-hold prose.
// A public offer is discoverable and sellable even if its checkout is not
// yet verified. Never manufacture a payment URL, hosted link or sale.
export const ALIEV_PUBLIC_ID='aliev-site-opportunity-snapshot-v1';

export function guardAliEvPublicCommerce(offer, direction={}){
 if(!offer || offer.public_id!==ALIEV_PUBLIC_ID) return offer;
 const clearance=direction?.schema==='evercraft.aliev.owner-commercial-authority.v1' &&
   direction?.product_public_id===ALIEV_PUBLIC_ID &&
   direction?.commercial_sales_authorized===true &&
   direction?.current_legal_hold===false;
 const paymentVerified=clearance &&
   direction?.payment_status?.verified_hosted_checkout===true &&
   /^https:\/\/buy\.stripe\.com\//.test(String(direction?.payment_status?.verified_human_offer_url||'')) &&
   /^plink_/.test(String(direction?.payment_status?.verified_link_id||'')) &&
   typeof direction?.payment_status?.last_readback_date==='string';
 const message=clearance
  ? 'AliEV commercial sales allowed by current founder direction. The existing $250 pilot is a configured product, but no buyer-facing checkout has been independently verified. A site screen and offer inquiry are not a paid order.'
  : 'AliEV commercial authority requires current founder review; this public discovery surface is non-transactional.';
 return {
  ...offer,
  commercial_state:clearance?'sell_now':'verification_required',
  machine_state:paymentVerified?'payment_ready_human_confirmation':'human_offer_checkout_not_verified',
  invocation_status:paymentVerified?String(offer.invocation_status||''):
    'DISCOVERY ONLY: no independently verified AliEV buyer checkout URL. This page is not a payment link, entitlement or completed sale.',
  confirmation:paymentVerified?String(offer.confirmation||''):
    message,
  human_ui_required:true,
  live_canary_evidence:paymentVerified?offer.live_canary_evidence||null:null
 };
}
