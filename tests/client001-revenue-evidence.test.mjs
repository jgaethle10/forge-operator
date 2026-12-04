import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {validateEvent,parseLedger,summarize,recordEvent} from '../scripts/client001-revenue-evidence.mjs';

function event(overrides={}){
 return {
  id:'C001-TEST-PAID-01',period:'2026-12',source:'fb-reel',
  stage:'paid_first_visit',count:2,revenue_cents:22000,
  evidence:'owner_aggregate',source_signal:'coded_email_and_owner',
  evidence_ref:'private-owner-aggregate-dec-01',recorded_at:'2026-12-04',
  first_time_only:true,...overrides
 };
}
test('new site has bounded source references in prepared mailto only, no hidden analytics',()=>{
 const html=fs.readFileSync('public/clients/on-the-go/review/index.html','utf8');
 assert.match(html,/const inquirySourceCodes=Object\.freeze/);
 assert.match(html,/t\.emailSourceLabel\+' '\+ref/);
 assert.match(html,/t\.emailSubject\+' \['\+ref\+'\]'/);
 assert.match(html,/emailSourceLabel:'Inquiry reference:'/);
 assert.match(html,/emailSourceLabel:'Referencia de consulta:'/);
 assert.match(html,/function inquirySourceCode\(\)/);
 assert.doesNotMatch(html,/<script[^>]*\bsrc=/);
 assert.doesNotMatch(html,/navigator\.sendBeacon|gtag\(|fbq\(|localStorage\.setItem|document\.cookie\s*=/);
 const fragment=html.match(/const inquirySourceCodes=Object\.freeze\(\{[\s\S]*?\}\);[\s\S]*?function inquirySourceCode\(\)\{[\s\S]*?^\}/m);
 assert.ok(fragment,'source extraction must be stable');
 const getCode=query=>{
  const context={window:{location:{search:query}},URLSearchParams,Object};
  return vm.runInNewContext(fragment[0]+'\ninquirySourceCode();',context);
 };
 assert.equal(getCode('?otg_source=fb-reel'),'OTG-FB-REEL');
 assert.equal(getCode('?otg_source=ig-reel'),'OTG-IG-REEL');
 assert.equal(getCode('?otg_source=partner'),'OTG-PARTNER');
 assert.equal(getCode(''),'OTG-WEB');
 assert.equal(getCode('?otg_source=javascript%3Aalert(1)'),'OTG-WEB');
 assert.equal(getCode('?otg_source=%0A%3Cscript%3E'),'OTG-WEB');
});
test('unknown state remains unknown, with zero claimed uplift or invoice',()=>{
 const r=summarize([]);
 assert.equal(r.event_count,0);
 assert.equal(r.owner_confirmed_first_paid_visits,null);
 assert.equal(r.confirmed_paid_revenue_cents,null);
 assert.equal(r.documented_partial_paid_revenue_cents,null);
 assert.equal(r.independently_verified_incremental_revenue_cents,null);
 assert.equal(r.compensation_terms_agreed,false);
 assert.equal(r.invoice_authorized,false);
 assert.deepEqual(r.by_source,{});
});
test('paid visits are accepted only with owner confirmation, first time and safe provenance',()=>{
 const good=validateEvent(event());
 assert.equal(good.count,2);
 for(const bad of [
  {first_time_only:false},{evidence:'evercraft_activity'},
  {source_signal:'owned_campaign'},{source:'all'},
  {count:-1},{revenue_cents:-100},
  {customer_name:'PRIVATE'},{phone_number:'509-123-4567'},
  {evidence_ref:'phone-509-123-1234.jpg'}, {id:'invalid'}
 ])assert.throws(()=>validateEvent(event(bad)));
 assert.throws(()=>validateEvent(event({
  stage:'booked',first_time_only:false,revenue_cents:22000
 })),/booking_requires_owner_report/);
});
test('source-associated completed paid jobs do not become a causal sales-lift claim',()=>{
 const paid=event();
 const uncertain=event({id:'C001-TEST-PAID-02',source:'web',
  evidence_ref:'private-owner-aggregate-dec-02',count:1,revenue_cents:null,
  source_signal:'owner_reported_campaign'});
 const inquiry=event({id:'C001-TEST-INQUIRY',stage:'inquiry',first_time_only:false,
  evidence:'evercraft_inbox_evidence',source_signal:'coded_email_observed',
  count:8,revenue_cents:null,evidence_ref:'evercraft-mail-review-dec-01'});
 const r=summarize([paid,uncertain,inquiry]);
 assert.equal(r.owner_confirmed_first_paid_visits,3);
 assert.equal(r.confirmed_paid_revenue_cents,null,'Do not pretend partial is total');
 assert.equal(r.documented_partial_paid_revenue_cents,22000);
 assert.equal(r.by_source['fb-reel'].owner_confirmed_first_paid_visits,2);
 assert.equal(r.by_source.web.owner_confirmed_first_paid_visits,1);
 assert.equal(r.by_source['fb-reel'].observed_inquiries,8);
 assert.equal(r.by_source.web.confirmed_paid_revenue_cents,null);
 assert.equal(r.independently_verified_incremental_revenue_cents,null);
 assert.equal(r.unpaid_or_unconfirmed_inquiries_never_counted,true);
});
test('voluntary aggregate before/after totals report a change, not causality',()=>{
 const base=event({id:'C001-BASE-NOV',period:'2026-11',source:'all',
  stage:'business_total',count:0,revenue_cents:100000,
  source_signal:'owner_business_aggregate',evidence_ref:'owner-summary-nov',
  first_time_only:false});
 const later=event({...base,id:'C001-BASE-DEC',period:'2026-12',
  revenue_cents:110000,evidence_ref:'owner-summary-dec'});
 const r=summarize([base,later]);
 assert.equal(r.business_total_comparison.observed_change_cents,10000);
 assert.equal(r.business_total_comparison.causal_evercraft_uplift_proven,false);
 assert.equal(r.owner_confirmed_first_paid_visits,null);
});
test('ledger is append-only, 0600, and duplicate or PII events fail closed',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'client001-evidence-test-'));
 const file=path.join(dir,'private','evidence.jsonl');
 try{
  const first=recordEvent(file,event());
  assert.equal(first.state,'AGGREGATE_EVIDENCE_RECORDED');
  assert.equal(fs.statSync(file).mode&0o077,0);
  assert.equal(parseLedger(fs.readFileSync(file,'utf8')).length,1);
  assert.throws(()=>recordEvent(file,event()),/duplicate_event_id/);
  assert.throws(()=>recordEvent(file,event({id:'C001-TEST-PAID-02',
   customer_email:'private@example.com'})),/unknown_or_private_field/);
  assert.equal(parseLedger(fs.readFileSync(file,'utf8')).length,1);
  const second=event({id:'C001-TEST-PAID-02',period:'2026-11',
   evidence_ref:'owner-dec-monthly-recap'});
  recordEvent(file,second);
  assert.equal(parseLedger(fs.readFileSync(file,'utf8')).length,2);
  const linked=path.join(dir,'symlink.jsonl');
  fs.symlinkSync(file,linked);
  assert.throws(()=>recordEvent(linked,event({id:'C001-TEST-PAID-03',
   evidence_ref:'owner-followup'})),/ledger_symlink_refused/);
 }finally{fs.rmSync(dir,{force:true,recursive:true})}
});
test('duplicate aggregate outcomes with different IDs and same evidence ref are refused',()=>{
 const e=event();
 const e2=event({id:'C001-TEST-PAID-02'});
 assert.throws(()=>parseLedger([e,e2].map(JSON.stringify).join('\n')),
  /duplicate_outcome_evidence/);
});
