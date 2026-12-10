#!/usr/bin/env node
/**
 * Read-only interpretation of the existing Saban public checkout GET canary.
 *
 * Does not query customers, create sessions, accept payments, modify providers,
 * send outreach, certify signed release provenance, or run any extra scheduler.
 * Even five healthy HTML forms cannot prove paid orders or fulfillment.
 */
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const SELL_NOW_OFFERS=Object.freeze([
  {slug:'findmypart',price:'$19',priority:'P0'},
  {slug:'website-audit',price:'$49',priority:'P0'},
  {slug:'site-survive',price:'$250',priority:'P0'},
  {slug:'ibmi-rescue',price:'$250',priority:'P1'},
  {slug:'legacy-rescue',price:'$299',priority:'P1'}
]);

const allowedSchema='evercraft.saban.checkout-release.v1';

function singleCheck(checks,route){
  const rows=checks.filter(row=>row && typeof row==='object' && row.route===route);
  return rows.length===1?rows[0]:null;
}

export function interpretCommercialCanary(canary,{expectedReleaseSha=null,now=new Date()}={}){
  if(expectedReleaseSha!==null && !/^[a-f0-9]{40}$/.test(expectedReleaseSha))
    throw new Error('expected_release_sha_invalid');
  const shapeOk=canary && typeof canary==='object' && !Array.isArray(canary) &&
    canary.schema===allowedSchema && Array.isArray(canary.checks) &&
    Array.isArray(canary.failures);
  if(!shapeOk)throw new Error('commercial_canary_schema_invalid');
  // Recalculate the generator's digest as a local tamper check. A hash is
  // NOT proof of the identity of the source, issuer or authorized operator.
  const withoutHash={...canary};
  delete withoutHash.receipt_hash;
  const actualHash='sha256:'+crypto.createHash('sha256').update(JSON.stringify(withoutHash)).digest('hex');
  const digestConsistent=canary.receipt_hash===actualHash;
  const observedTime=Date.parse(canary.observed_at||'');
  const ageMs=+new Date(now)-observedTime;
  const fresh=Number.isFinite(ageMs)&&ageMs>=-60000&&ageMs<=900000;
  const health=singleCheck(canary.checks,'/health');
  const healthHttpOk=health?.http===200;
  const checkoutTransport=health?.checkout_transport_ready===true;
  const observedSha=typeof health?.release_ref==='string'&&/^[a-f0-9]{40}$/.test(health.release_ref)?
    health.release_ref:null;
  const revisionState=expectedReleaseSha===null?'expected_release_not_supplied':
    observedSha===null?'observed_release_missing':
    observedSha===expectedReleaseSha?'source_sha_matches_declared_expectation':'source_revision_mismatch';
  const assertedRelease=healthHttpOk&&health.release_bound===true;
  const assertedDeployment=healthHttpOk&&health.deployment_bound===true;
  const offers=SELL_NOW_OFFERS.map(({slug,price,priority})=>{
    const row=singleCheck(canary.checks,'/offers/'+slug);
    const http=row?.http??null;
    const pageLoaded=http===200;
    const formComplete=pageLoaded&&row.email===true&&row.cta===true&&
      row.form===true&&row.correct_price===true&&row.price===price;
    const hosted=slug==='website-audit'&&row?.hosted_link_visible===true&&pageLoaded&&row.correct_price===true;
    const assisted=pageLoaded&&row?.assisted_contact_hold===true;
    let state='unreachable_or_missing';
    if(pageLoaded)state=hosted?'hosted_stripe_link_visible_requires_provider_verification':
      assisted?'assisted_contact_only':
      formComplete?'form_observed':'form_incomplete_or_held';
    const missing=[];
    if(!pageLoaded)missing.push('public_offer_http_200');
    if(hosted){
      missing.push('independent_stripe_link_status_and_paid_to_delivery_proof');
    }else if(assisted){
      missing.push('approved_owned_payment_transport_or_separate_exact_link');
    }else if(pageLoaded){
      if(row.email!==true)missing.push('receipt_email_field');
      if(row.cta!==true)missing.push('explicit_checkout_button');
      if(row.form!==true)missing.push('exact_offer_checkout_form_action');
      if(row.correct_price!==true||row.price!==price)missing.push('exact_approved_price_display');
    }
    return {slug,priority,expected_price:price,state,http,missing,
      checkout_path_verification:'GET_only',
      provider_checkout_created:false,
      payment_verified:false,
      fulfillment_verified:false,
      revenue_attributed:false};
  });

  // Health can be a self-reported observation, never independent release
  // attestation. No private provider or customer receipt is consumed here.
  const nextActions=[];
  if(!healthHttpOk)nextActions.push('verify_owned_fabric_health_and_public_https_origin');
  if(!fresh||!digestConsistent)nextActions.push('collect_fresh_original_checkout_canary_receipt');
  if(revisionState!=='source_sha_matches_declared_expectation')
    nextActions.push('reconcile_expected_and_observed_fabric_source_without_redeploying');
  if(!assertedRelease||!assertedDeployment)
    nextActions.push('reconcile_signed_owned_release_and_deployment_receipt_without_redeploying');
  if(!checkoutTransport)
    nextActions.push('review_owned_purchase_intent_and_payment_ops_transport_binding_without_exposing_credentials');
  if(offers.some(row=>row.state!=='form_observed'))
    nextActions.push('recheck_exact_offer_scope_price_and_public_get_forms');
  nextActions.push('separately_verify_authorized_provider_settlement_order_fulfillment_and_attribution');

  const readyToExposeUnverifiedForm=Boolean(healthHttpOk&&checkoutTransport&&assertedRelease&&
    assertedDeployment&&digestConsistent&&fresh&&revisionState==='source_sha_matches_declared_expectation'&&
    offers.every(row=>row.state==='form_observed'));
  return {
    schema:'evercraft.systemia.commercial-chain-readback.v1',
    observed_at:typeof canary.observed_at==='string'?canary.observed_at:null,
    overall_state:'HOLD',
    mission_priority:'FindMyPart_P0',
    public_health_http:health?.http??null,
    local_receipt_sha256_consistent:digestConsistent,
    local_receipt_age_seconds:Number.isFinite(ageMs)?Math.round(ageMs/1000):null,
    public_get_receipt_fresh:fresh,
    expected_release_sha:expectedReleaseSha,
    observed_public_release_sha:observedSha,
    source_revision_comparison:revisionState,
    checkout_transport_configured_claim:checkoutTransport,
    source_release_ref_bound_claim:assertedRelease,
    deployment_receipt_bound_claim:assertedDeployment,
    release_provenance_independently_verified:false,
    complete_public_form_claim:readyToExposeUnverifiedForm,
    offers,
    source_canary_failures:canary.failures.filter(x=>typeof x==='string'&&
      /^[a-z0-9_.-]{1,90}$/.test(x)).slice(0,30),
    stage_gates:{
      public_release:revisionState==='source_sha_matches_declared_expectation'?'revision_claim_matches_pin_not_attested':revisionState,
      exact_form_contract:offers.every(x=>x.state==='form_observed')?'observed_GET_only':'held',
      checkout_creation:'not_tested_no_POST',
      settlement:'not_verified',
      fulfillment:'not_verified',
      customer_acknowledgment:'not_verified',
      revenue_attribution:'not_verified',
    },
    next_actions:[...new Set(nextActions)],
    provenance_boundary:'public_GET_canary_claims_only_no_provider_or_customer_records',
    external_actions:0,
    checkout_posts:0,
    payments_initiated:0,
    production_mutations:0
  };
}

function secureRead(filename){
  if(!path.isAbsolute(filename))throw new Error('absolute_canary_path_required');
  const p=path.resolve(filename);
  let cursor=path.parse(p).root;
  for(const segment of p.slice(cursor.length).split(path.sep).filter(Boolean)){
    cursor=path.join(cursor,segment);
    if(fs.lstatSync(cursor).isSymbolicLink())throw new Error('symlinked_canary_path');
  }
  const st=fs.statSync(p);
  if(!st.isFile()||st.size<2||st.size>1024*1024||(st.mode&0o077)!==0)
    throw new Error('private_canary_file_required');
  return JSON.parse(fs.readFileSync(p,'utf8'));
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1])){
  try{
    if(process.argv.length!==3 && process.argv.length!==5)
      throw new Error('usage: node scripts/checkout-fabric-release-triage.mjs /absolute/private/checkout-canary.json [--expected-release-sha 40HEX]');
    if(process.argv.length===5 && process.argv[3]!=='--expected-release-sha')
      throw new Error('expected_release_argument_invalid');
    const expectedReleaseSha=process.argv.length===5?process.argv[4]:null;
    console.log(JSON.stringify(interpretCommercialCanary(secureRead(process.argv[2]),{expectedReleaseSha}),null,2));
  }catch(e){
    console.error('COMMERCIAL_READBACK_HELD '+String(e.message||'unavailable').slice(0,120));
    process.exitCode=2;
  }
}
