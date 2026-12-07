import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {runCanary} from './checkout-fabric-live-canary.mjs';
import {interpretCommercialCanary,SELL_NOW_OFFERS} from './checkout-fabric-release-triage.mjs';

function offlineGetFixture({ready=true,missing=null,omitted=null,receipt=true,hostedAudit=false}={}){
  const calls=[];
  const fetchImpl=async(url,opts)=>{
    calls.push({url,method:opts.method});
    const pathname=new URL(url).pathname;
    if(pathname==='/health'){
      return new Response(JSON.stringify({
        source_release_ref:'a'.repeat(40),
        source_release_ref_bound:receipt,
        deployment_receipt_bound:receipt,
        human_offer_checkout_enabled:ready
      }),{status:200});
    }
    const slug=pathname.split('/').at(-1);
    if(slug===missing)return new Response('not found',{status:404});
    const price=SELL_NOW_OFFERS.find(x=>x.slug===slug)?.price||'$0';
    const form=ready?'<form action="/api/offers/'+slug+'/checkout"><input name="customer_ref" type="email"><button>Continue to checkout</button>'+price+'</form>':
      '<p>Online checkout is temporarily unavailable</p>'+price;
    const hosted=slug==='website-audit'&&hostedAudit?
      '<a href="https://buy.stripe.com/bJe28kfD885M9SP49n0Jq07">Start my $49 audit</a>'+price:
      form;
    return new Response(slug===omitted?'<p>missing fields</p>'+price:hosted,{status:200});
  };
  return {fetchImpl,calls};
}

test('five complete GET forms are not a provider payment, release or revenue receipt',async()=>{
  const {fetchImpl,calls}=offlineGetFixture();
  const observed=await runCanary({fetchImpl});
  assert.equal(observed.passed,true);
  const report=interpretCommercialCanary(observed,{expectedReleaseSha:'a'.repeat(40)});
  assert.equal(report.overall_state,'HOLD');
  assert.equal(report.complete_public_form_claim,true);
  assert.equal(report.release_provenance_independently_verified,false);
  assert.equal(report.source_revision_comparison,'source_sha_matches_declared_expectation');
  assert.equal(report.local_receipt_sha256_consistent,true);
  assert.equal(report.public_get_receipt_fresh,true);
  assert.equal(report.stage_gates.public_release,'revision_claim_matches_pin_not_attested');
  assert.equal(report.offers.length,5);
  assert.equal(report.offers[0].slug,'findmypart');
  assert.ok(report.offers.every(x=>x.state==='form_observed'));
  assert.equal(report.stage_gates.checkout_creation,'not_tested_no_POST');
  assert.equal(report.stage_gates.settlement,'not_verified');
  assert.equal(report.stage_gates.fulfillment,'not_verified');
  assert.equal(report.stage_gates.revenue_attribution,'not_verified');
  assert.deepEqual(calls.map(x=>x.method),Array(6).fill('GET'));
});

test('unconfigured commerce transport marks all offers held without fake paid claims',async()=>{
  const observed=await runCanary({fetchImpl:offlineGetFixture({ready:false,receipt:false}).fetchImpl});
  const report=interpretCommercialCanary(observed);
  assert.equal(observed.passed,false);
  assert.equal(report.checkout_transport_configured_claim,false);
  assert.equal(report.deployment_receipt_bound_claim,false);
  assert.equal(report.complete_public_form_claim,false);
  assert.equal(report.offers.filter(x=>x.state==='form_incomplete_or_held').length,5);
  assert.ok(report.next_actions.includes('review_owned_purchase_intent_and_payment_ops_transport_binding_without_exposing_credentials'));
  assert.ok(report.source_canary_failures.includes('checkout_transport_unconfigured'));
  assert.ok(report.offers.every(x=>x.payment_verified===false));
});

test('real Stripe-hosted website audit is not confused with a native Fabric checkout',async()=>{
  const canary=await runCanary({fetchImpl:offlineGetFixture({ready:false,receipt:false,hostedAudit:true}).fetchImpl});
  const readback=interpretCommercialCanary(canary,{expectedReleaseSha:'a'.repeat(40)});
  const audit=readback.offers.find(x=>x.slug==='website-audit');
  const part=readback.offers.find(x=>x.slug==='findmypart');
  assert.equal(audit.state,'hosted_stripe_link_visible_requires_provider_verification');
  assert.deepEqual(audit.missing,['independent_stripe_link_status_and_paid_to_delivery_proof']);
  assert.equal(part.state,'assisted_contact_only');
  assert.equal(readback.overall_state,'HOLD');
  assert.equal(readback.complete_public_form_claim,false);
  assert.equal(readback.stage_gates.settlement,'not_verified');
  assert.ok(canary.failures.includes('website-audit_hosted_link_requires_independent_provider_and_fulfillment_verification'));
});

test('FindMyPart missing public GET route is P0 even with all other pages',async()=>{
  const observed=await runCanary({fetchImpl:offlineGetFixture({missing:'findmypart'}).fetchImpl});
  const report=interpretCommercialCanary(observed);
  assert.equal(report.offers[0].state,'unreachable_or_missing');
  assert.deepEqual(report.offers[0].missing,['public_offer_http_200']);
  assert.equal(report.offers[0].priority,'P0');
  assert.equal(report.stage_gates.exact_form_contract,'held');
});

test('missing customer email cannot be confused with a complete checkout',async()=>{
  const observed=await runCanary({fetchImpl:offlineGetFixture({omitted:'website-audit'}).fetchImpl});
  const report=interpretCommercialCanary(observed);
  assert.ok(report.offers[1].missing.includes('receipt_email_field'));
  assert.equal(report.complete_public_form_claim,false);
});

test('invalid, empty and duplicated evidence does not elevate public readiness',()=>{
  assert.throws(()=>interpretCommercialCanary({schema:'x',checks:[],failures:[]}),/schema_invalid/);
  const rows=SELL_NOW_OFFERS.map(x=>({route:'/offers/'+x.slug,http:200,email:true,cta:true,form:true,correct_price:true,price:x.price}));
  rows.unshift({route:'/health',http:200,checkout_transport_ready:true,release_bound:true,deployment_bound:true});
  rows.push({...rows[0]});
  const out=interpretCommercialCanary({schema:'evercraft.saban.checkout-release.v1',checks:rows,failures:[]});
  assert.equal(out.complete_public_form_claim,false);
  assert.equal(out.public_health_http,null);
});


test('missing approved release pin never passes commercial form readiness',async()=>{
  const canary=await runCanary({fetchImpl:offlineGetFixture().fetchImpl});
  const report=interpretCommercialCanary(canary);
  assert.equal(report.complete_public_form_claim,false);
  assert.equal(report.source_revision_comparison,'expected_release_not_supplied');
  assert.equal(report.stage_gates.public_release,'expected_release_not_supplied');
  assert.equal(report.overall_state,'HOLD');
});

test('release drift fails even if checkout forms, transport and deployment claim all pass',async()=>{
  const canary=await runCanary({fetchImpl:offlineGetFixture().fetchImpl});
  const report=interpretCommercialCanary(canary,{expectedReleaseSha:'b'.repeat(40)});
  assert.equal(report.source_revision_comparison,'source_revision_mismatch');
  assert.equal(report.complete_public_form_claim,false);
  assert.ok(report.next_actions.includes('reconcile_expected_and_observed_fabric_source_without_redeploying'));
  assert.equal(report.stage_gates.settlement,'not_verified');
});

test('tampered or stale public canary cannot be counted as current production form',async()=>{
  const canary=await runCanary({fetchImpl:offlineGetFixture().fetchImpl});
  canary.checks[1].form=false;
  const tampered=interpretCommercialCanary(canary,{expectedReleaseSha:'a'.repeat(40)});
  assert.equal(tampered.local_receipt_sha256_consistent,false);
  assert.equal(tampered.complete_public_form_claim,false);
  const original=await runCanary({fetchImpl:offlineGetFixture().fetchImpl});
  const stale=interpretCommercialCanary(original,{
    expectedReleaseSha:'a'.repeat(40),
    now:new Date(Date.parse(original.observed_at)+16*60*1000)
  });
  assert.equal(stale.public_get_receipt_fresh,false);
  assert.equal(stale.complete_public_form_claim,false);
});

test('malformed owner release pin is rejected, not inferred from public health',async()=>{
  const canary=await runCanary({fetchImpl:offlineGetFixture().fetchImpl});
  assert.throws(()=>interpretCommercialCanary(canary,{expectedReleaseSha:'latest'}),/expected_release_sha_invalid/);
});
test('CLI only reads private absolute receipt file and prints sanitized summary',async(t)=>{
  const fixture=offlineGetFixture({ready:false});
  const receipt=await runCanary({fetchImpl:fixture.fetchImpl});
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-commerce-readback-'));
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
  const file=path.join(temp,'checkout-canary.json');
  fs.writeFileSync(file,JSON.stringify(receipt),{mode:0o600});
  const run=(candidate)=>spawnSync(process.execPath,[new URL('./checkout-fabric-release-triage.mjs',import.meta.url).pathname,candidate],{encoding:'utf8',timeout:10000});
  const ok=run(file);
  assert.equal(ok.status,0,ok.stderr);
  assert.equal(JSON.parse(ok.stdout).overall_state,'HOLD');
  assert.equal(JSON.parse(ok.stdout).source_revision_comparison,'expected_release_not_supplied');
  const withPin=spawnSync(process.execPath,[
    new URL('./checkout-fabric-release-triage.mjs',import.meta.url).pathname,
    file,'--expected-release-sha','a'.repeat(40)
  ],{encoding:'utf8',timeout:10000});
  assert.equal(withPin.status,0,withPin.stderr);
  assert.equal(JSON.parse(withPin.stdout).source_revision_comparison,'source_sha_matches_declared_expectation');
  fs.chmodSync(file,0o644);
  const denied=run(file);
  assert.equal(denied.status,2);
  assert.match(denied.stderr,/private_canary_file_required/);
});
