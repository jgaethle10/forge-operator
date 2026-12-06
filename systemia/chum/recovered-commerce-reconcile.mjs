// Independent audit of the existing owned CHUM catalog and direct-door ledger.
// No routing, network, checkout, scheduling, or execution authority.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const mappings = Object.freeze({
  'findmypart-paid-hunt-v1':'findmypart',
  'findmypart-part-passport-v1':'findmypart',
  'findmypart-repair-shop-desk-v1':'findmypart',
  'site-survive-rapid-audit-v1':'site-survive',
  'foundry-app-escape-audit-v1':'foundry-app-escape',
  'capability-concierge-v1':null,
  'aliev-site-opportunity-snapshot-v1':'aliev',
  'forensiscope-evidence-review-v1':'forensiscope'
});
const fail = (why) => {throw new Error(why);};
function index(rows, key) {
  if (!Array.isArray(rows)) fail('invalid_rows');
  const m = new Map();
  for (const r of rows) {
    if (!r || typeof r[key] !== 'string' || !r[key].trim() || m.has(r[key])) fail('missing_or_duplicate_identity');
    m.set(r[key], r);
  }
  return m;
}
export function reconcileCommerce(catalog, ledger) {
  if (catalog?.schema !== 'evercraft.machine-catalog.snapshot.v1' || ledger?.schema !== 'evercraft.direct-door-readiness.v2') fail('unknown_schema');
  const offers = index(catalog.offers,'public_id');
  const products = index(ledger.products,'slug');
  const rows = Object.entries(mappings).map(([id,slug])=>{
    const offer = offers.get(id), p = slug ? products.get(slug) : null;
    const claimsLive = /\bLIVE\b/.test(String(offer?.invocation_status ?? ''));
    const paidAdvertised = offer?.commercial_state === 'sell_now';
    const reasons = [];
    if (!offer) reasons.push('offer_missing');
    if (!slug) reasons.push('universal_route_not_independently_verified');
    else if (!p) reasons.push('readiness_entry_missing');
    else {
      if (p.direct_callable !== true) reasons.push('direct_route_not_declared_callable');
      if (p.registry_published !== true) reasons.push('registry_not_declared_published');
      if (!Array.isArray(p.blocking_gates) || p.blocking_gates.length) reasons.push('blocking_gates_present_or_unknown');
      if (typeof p.state !== 'string' || /held|pending|blocked|retired/i.test(p.state)) reasons.push('readiness_state_held_or_unknown');
    }
    if (catalog.source_state !== 'owned_runtime_verified') reasons.push('catalog_runtime_not_verified_by_this_audit');
    if (!offer?.live_canary_evidence) reasons.push('catalog_canary_missing');
    if (offer?.public_url) {
      try {const u=new URL(offer.public_url); if(u.protocol!=='https:' || u.username || u.password || /(^|\.)base44\.app$/i.test(u.hostname)) reasons.push('unsafe_or_retired_url');}
      catch {reasons.push('invalid_url');}
    } else if (offer) reasons.push('public_url_missing');
    const routeHeld = !p || p.direct_callable!==true || !Array.isArray(p.blocking_gates) || p.blocking_gates.length>0 || typeof p.state!=='string' || /held|pending|blocked|retired/i.test(p.state);
    return {public_id:id,product_slug:slug,advertised_commercial_state:offer?.commercial_state??null,advertised_machine_state:offer?.machine_state??null,live_language:claimsLive,advertised_paid_offer:paidAdvertised,declared_direct_callable:p?.direct_callable===true,live_claim_vs_held_route:claimsLive&&routeHeld,decision:reasons.length?'HOLD_FOR_ROUTE_REVIEW':'REVIEW_DECLARED_ROUTE',reasons,checkout_authorized:false,fulfillment_authorized:false,execution_authorized:false};
  });
  return {schema:'evercraft.chum.recovered-commerce-reconciliation.v1',scope:'eight explicit recovered-contract-related offer identities; static audit only',catalog_source_state:catalog.source_state??null,counts:{audited:rows.length,live_claim_conflicts:rows.filter(r=>r.live_claim_vs_held_route).length,holds:rows.filter(r=>r.decision==='HOLD_FOR_ROUTE_REVIEW').length,advertised_paid:rows.filter(r=>r.advertised_paid_offer).length},rows,external_canary_performed:false,revenue_verified:false};
}
if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const root=resolve(process.argv[2]||'.');
  const c=readFileSync(resolve(root,'public/.well-known/evercraft-machine-catalog.json'));
  const l=readFileSync(resolve(root,'public/.well-known/evercraft-direct-door-readiness.json'));
  const report=reconcileCommerce(JSON.parse(c),JSON.parse(l));
  report.input_sha256={catalog:createHash('sha256').update(c).digest('hex'),ledger:createHash('sha256').update(l).digest('hex')};
  console.log(JSON.stringify(report,null,2));
}
