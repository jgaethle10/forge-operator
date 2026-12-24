// Synthetic browser qualification. No network access to real providers.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chromium} from 'playwright';
const html=fs.readFileSync(new URL('../apps/next-dollar-os/index.html',import.meta.url),'utf8');
const origin='https://next-dollar.example.test',continuity='/home/api/executive/commercial-continuity',payments='/home/api/executive/payments';
const now=new Date().toISOString();
const mail={schema:'evercraft.revenue.commercial-continuity.v1',state:'partial_history_reconciled',review_only:true,send_authority:false,payment_verified:false,external_effects_authorized:false,full_history_confirmed:false,verified_customer_outreach:null,verified_cash_usd:null,historical_rows:3,metadata_matches:2,historical_review_required:1,recent_provider_messages:5,recent_outbound:2,recent_inbound:3,recent_observed_at:now};
const settled={ok:true,schema:'evercraft.home.payments-readback.v1',state:'verified_settled_snapshot',source:'evercraft_payments',period:'rolling_seven_days',currency:'USD',full_period_covered:true,provider_receipts_redacted:true,order_or_entitlement_created:false,payment_execution_performed:false,gross_is_not_net_profit:true,verified_paid_orders:1,gross_settled_cents:4900,source_verified_at:now};
const configured=html.replace('name="evercraft-private-heartbeat-route" content=""','name="evercraft-private-heartbeat-route" content="'+continuity+'"').replace('name="evercraft-private-payments-route" content=""','name="evercraft-private-payments-route" content="'+payments+'"');
const browser=await chromium.launch({headless:true});
try{
 for(const viewport of [{width:1280,height:800},{width:390,height:844}]){
  const page=await browser.newPage({viewport});
  let source=html,mailResponse=mail,paymentResponse=settled,paymentStatus=200,requests=[],errors=[];
  page.on('pageerror',error=>errors.push(String(error)));
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.origin!==origin){await route.abort();return}
   if(u.pathname==='/'){await route.fulfill({contentType:'text/html',body:source});return}
   requests.push({path:u.pathname,method:route.request().method()});
   if(u.pathname===continuity){await route.fulfill({json:{commercial_continuity:mailResponse}});return}
   if(u.pathname===payments){await route.fulfill({status:paymentStatus,json:paymentResponse});return}
   await route.abort();
  });
  await page.goto(origin);
  assert.equal(requests.length,0,'default must never call an endpoint');
  assert.match(await page.locator('#paymentStatus').innerText(),/unknown/i);
  source=configured;await page.reload();
  await page.waitForFunction(()=>document.querySelector('#paymentScore').textContent.includes('$49.00')&&document.querySelector('#continuityScore').textContent.includes('Metadata matches'));
  assert.match(await page.locator('#continuityScore').innerText(),/Historical rows\s*3/);
  assert.match(await page.locator('#paymentScore').innerText(),/Gross settled \(7 days\)\s*\$49.00/);
  assert.ok(!(await page.locator('#score').innerText()).includes('$49.00'),'never add seven-day settlement to local daily scoreboard');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  paymentStatus=403;await page.locator('#refreshPayments').click();
  await page.waitForFunction(()=>document.querySelector('#paymentStatus').textContent.includes('permission required'));
  assert.equal(await page.locator('#paymentScore').innerText(),'');
  paymentStatus=200;paymentResponse={...settled,full_period_covered:false};await page.locator('#refreshPayments').click();
  await page.waitForFunction(()=>document.querySelector('#paymentStatus').textContent.includes('held or unavailable'));
  assert.equal(await page.locator('#paymentScore').innerText(),'');
  mailResponse={...mail,send_authority:true};await page.locator('#refreshContinuity').click();
  await page.waitForFunction(()=>document.querySelector('#continuityStatus').textContent.includes('held or unavailable'));
  assert.equal(await page.locator('#continuityScore').innerText(),'');
  assert.ok(requests.every(x=>x.method==='GET'&&[continuity,payments].includes(x.path)));
  assert.deepEqual(errors,[]);
  await page.close();
 }
 console.log('Next Dollar synthetic desktop/mobile: PASS; no live provider activity');
}finally{await browser.close()}
