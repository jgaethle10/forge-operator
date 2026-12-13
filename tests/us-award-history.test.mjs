import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
 runUsFundingHistory,normalizeUsAwardRecord,normalizeUsTransaction,
 normalizeUsSubaward,classifyUsFundingReceipt
} from '../systemia/revenue-desk/us-award-history.mjs';
import {runCompanyHeartbeat} from '../systemia/organism/kaidance-company-heartbeat-runner.mjs';

const now=new Date('2026-12-13T20:00:00.000Z');
const award={
 'Award ID':'W912DW26C0001',
 generated_internal_id:'CONT_AWD_W912DW26C0001_9700_-NONE-_-NONE-',
 'Award Type':'PROCUREMENT CONTRACT',
 'Contract Award Type':'DEFINITIVE CONTRACT',
 'Recipient Name':'NORTHWEST INFRASTRUCTURE RESEARCH LLC',
 'Recipient UEI':'A1B2C3D4E5F6',
 'Awarding Agency':'Department of Defense',
 'Awarding Sub Agency':'U.S. Army Corps of Engineers',
 'Funding Agency':'Department of Defense',
 'Funding Sub Agency':'U.S. Army Corps of Engineers',
 Description:'GIS, geospatial hazard mapping and infrastructure resilience research',
 'Award Amount':1250000,
 'Total Outlays':125000,
 'Base Obligation Date':'2026-12-01',
 'Last Modified Date':'2026-12-10',
 'Start Date':'2026-12-01',
 'End Date':'2027-11-30',
 'Place of Performance State Code':53
};
const transactionRows=[
 {id:'TX-1',action_date:'2026-12-01',action_type:'A',action_type_description:'NEW',
  modification_number:'0',description:'Initial obligation',type:'A',
  federal_action_obligation:1000,face_value_loan_guarantee:null,original_loan_subsidy_cost:null},
 {id:'TX-2',action_date:'2026-12-10',action_type:'M',action_type_description:'MODIFICATION',
  modification_number:'P00001',description:'Partial deobligation',type:'A',
  federal_action_obligation:-200,face_value_loan_guarantee:null,original_loan_subsidy_cost:null}
];
const subawardRows=[
 {id:7001,subaward_number:'SUB-01',description:'Independent GIS validation support',
  action_date:'2026-12-11',amount:250,recipient_name:'CASCADIA DATA SERVICES LLC'}
];
const response=(body,status=200)=>new Response(JSON.stringify(body),{
 status,headers:{'content-type':'application/json'}
});
function fixtureFetcher({fail=false}={}){
 const calls=[];
 const fetcher=async(url,options)=>{
  calls.push({url,options});
  if(fail)throw Error('network unavailable');
  if(url.endsWith('/search/spending_by_award/'))return response({
   results:[award],page_metadata:{page:1,hasNext:false}
  });
  if(url.endsWith('/transactions/'))return response({
   results:transactionRows,page_metadata:{page:1,hasNext:false}
  });
  if(url.endsWith('/subawards/'))return response({
   results:subawardRows,page_metadata:{page:1,hasNext:false}
  });
  throw Error('unexpected_endpoint');
 };
 return {fetcher,calls};
}
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'us-award-history-'));

test('normalizers preserve distinct award, obligation, outlay and subaward amount types',()=>{
 const normalized=normalizeUsAwardRecord(award,{observedAt:now.toISOString()});
 assert.equal(normalized.place_of_performance_state,'WA');
 assert.equal(normalized.award_amount_usd,1250000);
 assert.equal(normalized.total_outlays_usd,125000);
 assert.equal(normalized.cumulative_transaction_obligation_usd,null);
 assert.equal(normalized.available_subcontract_budget_usd,null);
 assert.equal(normalized.evercraft_revenue_usd,null);
 assert.equal(normalizeUsAwardRecord({...award,'Place of Performance State Code':6}),null);
 const tx=normalizeUsTransaction(transactionRows[1]);
 assert.equal(tx.federal_action_obligation_usd,-200);
 const sub=normalizeUsSubaward(subawardRows[0],{
  primeAwardId:award['Award ID'],primeRecipientName:award['Recipient Name'],observedAt:now.toISOString()
 });
 assert.equal(sub.reported_subaward_amount_usd,250);
 assert.equal(sub.available_subcontract_budget_usd,null);
});

test('official USAspending adapter fetches bounded PNW awards, transactions and reported subawards privately',async()=>{
 const out=temp(),{fetcher,calls}=fixtureFetcher();
 try{
  const result=await runUsFundingHistory({outDir:out,now,fetcher});
  assert.equal(result.report.status,'fetched');
  assert.equal(result.report.awards_observed,1);
  assert.equal(result.report.transactions_observed,2);
  assert.equal(result.report.reported_subawards_observed,1);
  assert.equal(calls.length,3);
  const awardRow=result.report.review_candidates[0];
  assert.equal(awardRow.place_of_performance_state,'WA');
  assert.equal(awardRow.award_amount_usd,1250000);
  assert.equal(awardRow.total_outlays_usd,125000);
  assert.equal(awardRow.cumulative_transaction_obligation_usd,800);
  assert.equal(awardRow.obligation_coverage,'all_returned_transactions_read');
  assert.equal(awardRow.reported_subaward_amount_usd,250);
  assert.equal(awardRow.available_subcontract_budget_usd,null);
  assert.equal(awardRow.evercraft_revenue_usd,null);
  assert.equal(result.report.authority.outreach_authorized,false);
  assert.equal(result.report.authority.payment_authorized,false);
  assert.equal(classifyUsFundingReceipt(result.report,now).status,'verified_source_receipt');
  const request=JSON.parse(calls[0].options.body);
  assert.deepEqual(request.filters.place_of_performance_locations,[
   {country:'USA',state:'WA'},{country:'USA',state:'OR'},{country:'USA',state:'ID'},
   {country:'USA',state:'MT'},{country:'USA',state:'AK'}
  ]);
  assert.equal(request.filters.time_period[0].date_type,'action_date');
  assert.deepEqual(request.filters.award_type_codes,['A','B','C','D','02','03','04','05']);
  const state=JSON.parse(fs.readFileSync(path.join(out,'state.json'),'utf8'));
  assert.equal(state.record_history.length,4);
  assert.ok(state.record_history.every(x=>x.record&&x.record_hash));
  assert.equal(fs.statSync(path.join(out,'state.json')).mode&0o077,0);
  const queue=JSON.parse(fs.readFileSync(path.join(out,'queue.json'),'utf8'));
  assert.equal(queue.execution_authorized,false);
  assert.equal(queue.no_external_contacts,true);
  assert.equal(queue.candidates[0].available_subcontract_budget_usd,null);
 }finally{fs.rmSync(out,{recursive:true,force:true})}
});

test('same-heartbeat integration routes verified award evidence into Systemia without granting dispatch',async()=>{
 const out=temp(),company=path.join(out,'kaidance-company-heartbeat');
 try{
  const {fetcher}=fixtureFetcher();
  const pulse=await runUsFundingHistory({outDir:path.join(out,'kaidance-us-funding-history'),now,fetcher});
  const result=runCompanyHeartbeat({root:'.',outDir:company,now,usFundingReceipt:pulse.report});
  assert.equal(result.report.us_funding.status,'verified_source_receipt');
  const candidate=result.queue.candidates.find(x=>x.lane_key==='government-funding');
  assert.ok(candidate);
  assert.equal(candidate.award_id,'W912DW26C0001');
  assert.equal(candidate.cumulative_transaction_obligation_usd,800);
  assert.equal(candidate.available_subcontract_budget_usd,null);
  assert.equal(candidate.outreach_authorized,false);
  assert.equal(candidate.execution_authorized,false);
  assert.equal(result.queue.execution_authorized,false);
  assert.equal(result.mission_snapshot.counts.admitted,0);
  assert.equal(result.next_action.execution_performed,false);
  assert.equal(result.next_action.customer_contacts,0);
 }finally{fs.rmSync(out,{recursive:true,force:true})}
});

test('six-hour cooldown avoids repeat API calls; source failure clears stale review candidates',async()=>{
 const out=temp();
 try{
  const first=fixtureFetcher();
  const initial=await runUsFundingHistory({outDir:out,now,fetcher:first.fetcher});
  assert.equal(initial.report.status,'fetched');
  const cooldownAt=new Date(+now+5*60*1000);
  const cooldown=await runUsFundingHistory({outDir:out,now:cooldownAt,
   fetcher:async()=>{throw Error('cooldown must not fetch')}});
  assert.equal(cooldown.report.status,'cooldown');
  assert.equal(first.calls.length,3);
  assert.equal(cooldown.report.review_candidates.length,1);
  assert.equal(classifyUsFundingReceipt(cooldown.report,cooldownAt).status,'verified_source_receipt');
  const failed=await runUsFundingHistory({outDir:out,now:new Date(+now+7*60*60*1000),
   fetcher:fixtureFetcher({fail:true}).fetcher});
  assert.equal(failed.report.status,'held_source_error');
  assert.equal(failed.report.review_candidates.length,0);
  assert.equal(classifyUsFundingReceipt(failed.report,new Date(+now+7*60*60*1000)).status,'held_source_error');
  const state=JSON.parse(fs.readFileSync(path.join(out,'state.json'),'utf8'));
  assert.deepEqual(state.active_awards,[]);
 }finally{fs.rmSync(out,{recursive:true,force:true})}
});

test('tampered or stale USAspending receipts cannot enter the company queue',async()=>{
 const out=temp();
 try{
  const {fetcher}=fixtureFetcher();
  const report=(await runUsFundingHistory({outDir:out,now,fetcher})).report;
  const tampered=structuredClone(report);
  tampered.review_candidates[0].outreach_authorized=true;
  assert.equal(classifyUsFundingReceipt(tampered,now).status,'invalid');
  assert.equal(classifyUsFundingReceipt(report,new Date(+now+25*60*60*1000)).status,'stale');
  const result=runCompanyHeartbeat({root:'.',outDir:path.join(out,'company'),now,
   usFundingReceipt:tampered});
  assert.equal(result.report.us_funding.status,'invalid');
  assert.equal(result.queue.candidates.some(x=>x.lane_key==='government-funding'),false);
 }finally{fs.rmSync(out,{recursive:true,force:true})}
});
