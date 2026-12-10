#!/usr/bin/env node
/**
 * Owner-host, manually invoked, GET-only Evercraft LLC Stripe hosted-link
 * payment readback. Reuses the existing Kaidance private-key and Stripe GET
 * transport and the canonical hosted-link settlement verifier.
 *
 * NO POST, new Stripe link/session, charge, journal write, fulfillment,
 * publication, cron, new supervisor child or customer-data stdout.
 * A paid fixture or Stripe return URL alone never unlocks delivery.
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {privateKeyFile,stripeGet} from './kaidance-stripe-readonly.mjs';
import {
  readEvercraftHostedOfferRegistry,reconcileEvercraftHostedLinks
} from './hosted-link-settlement-bridge.mjs';

const ROOT=path.resolve(fileURLToPath(new URL('../../',import.meta.url)));
const ref=(value,prefix)=>{
  if(typeof value!=='string'||!new RegExp('^'+prefix+'[A-Za-z0-9_]{3,200}$').test(value))
    throw Error('stripe_provider_reference_invalid');
  return value;
};

export function createEvercraftHostedStripeReadAdapter({
  keyFile,fetchFn=fetch,repoRoot=ROOT
}={}){
  const pinned=readEvercraftHostedOfferRegistry();
  const links=new Set(pinned.offers.map(x=>x.payment_link_id));
  // Reuse the existing private key-file preflight: no credentials in source,
  // 0600 local file outside Git checkout, live restricted/read key.
  if(typeof keyFile!=='string'||!path.isAbsolute(keyFile))
    throw Error('private_stripe_key_absolute_path_required');
  // Reject symlinks anywhere in the credential path rather than trusting only
  // the leaf: a shared directory alias must not become a secret-data route.
  let cursor=path.parse(keyFile).root;
  for(const part of path.resolve(keyFile).slice(cursor.length).split(path.sep).filter(Boolean)){
    cursor=path.join(cursor,part);
    if(fs.lstatSync(cursor).isSymbolicLink())
      throw Error('private_stripe_key_symlinked_path');
  }
  const key=privateKeyFile(keyFile,repoRoot);
  if(!key.startsWith('rk_live_'))
    throw Error('private_restricted_live_stripe_read_key_required');
  const get=(endpoint)=>stripeGet(endpoint,key,fetchFn);
  return Object.freeze({
    getAccount:()=>get('/v1/account'),
    listCheckoutSessions({paymentLinkId,startingAfter=null,limit=100}={}){
      if(!links.has(paymentLinkId))throw Error('payment_link_not_approved_evercraft_hosted_registry');
      if(!Number.isInteger(limit)||limit<1||limit>100)throw Error('stripe_session_limit_invalid');
      const query=new URLSearchParams({payment_link:paymentLinkId,limit:String(limit)});
      if(startingAfter!==null)query.set('starting_after',ref(startingAfter,'cs_'));
      return get('/v1/checkout/sessions?'+query.toString());
    },
    retrieveCheckoutSession:(sid)=>get('/v1/checkout/sessions/'+ref(sid,'cs_')),
    listSessionLineItems:(sid)=>get('/v1/checkout/sessions/'+ref(sid,'cs_')+'/line_items?limit=100'),
    retrievePaymentIntent:(id)=>get('/v1/payment_intents/'+ref(id,'pi_')),
    retrieveCharge:(id)=>get('/v1/charges/'+ref(id,'ch_'))
  });
}

export async function runEvercraftHostedProviderReadback({
  keyFile,fetchFn=fetch,maxPagesPerLink=3,repoRoot=ROOT
}={}){
  if(!Number.isInteger(maxPagesPerLink)||maxPagesPerLink<1||maxPagesPerLink>10)
    throw Error('private_readback_page_budget_invalid');
  const provider=createEvercraftHostedStripeReadAdapter({keyFile,fetchFn,repoRoot});
  const result=await reconcileEvercraftHostedLinks({provider,maxPagesPerLink,commit:false});
  if(result.ok===false)return {
    schema:'evercraft.payments.evercraft-hosted-owner-readback.v1',
    state:'HOLD', reason:result.reason,verified_paid:null,exhaustive:false,
    canonical_orders_written:0,payments_initiated:0
  };
  return {
    schema:'evercraft.payments.evercraft-hosted-owner-readback.v1',
    state:'REVIEW_ONLY',
    observed_at:result.observed_at,
    merchant_account_verified:result.account_identity_verified,
    complete_payment_link_history:result.exhaustive,
    incomplete_link_keys:result.incomplete_links,
    paid_pending_review_count:result.verified_paid,
    reversal_review_hold_count:result.review_holds,
    unverified_or_unpaid_session_count:result.unverified,
    reviewed_links:result.per_offer,
    canonical_orders_written:0,
    private_receipts_written:result.receipts_written,
    payments_initiated:0,
    fulfillment_authorized:false,
    revenue_attribution_verified:false,
    production_mutations:0,
    evidence_boundary:'authenticated_GET_only_not_canonical_order_or_delivery'
  };
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1])){
  try{
    if(process.argv.length!==4||process.argv[2]!=='--key-file')
      throw Error('usage: node evercraft-hosted-stripe-readback.mjs --key-file /ABS/PRIVATE/STRIPE/READ_KEY_FILE');
    const report=await runEvercraftHostedProviderReadback({keyFile:process.argv[3]});
    console.log(JSON.stringify(report,null,2));
    if(report.state!=='REVIEW_ONLY'||!report.complete_payment_link_history)
      process.exitCode=2;
  }catch(err){
    // No credentials, provider JSON or internal file content in stdout/stderr.
    const recognized=/^(?:stripe_|payment_link_|private_|evercraft_|approved_|authenticated_|exact_)/.test(String(err?.message||''));
    console.error('EVERCRAFT_HOSTED_READBACK_HOLD '+(recognized?err.message:'owner_readback_not_available'));
    process.exitCode=2;
  }
}
