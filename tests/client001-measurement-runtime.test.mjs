import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Readable} from 'node:stream';
import {createMeasurementHandler,readMeasurementRows,renderMonthlyImpact,
 draftCampaignLink,validateBeacon,pruneAggregates}
 from '../systemia/clients/client001/measurement-runtime.mjs';

const host='onthego.example.invalid';
const event={stage:'page_visit',source:'evercraft_social',campaign:'winter-service'};
const campaigns=[{source:'evercraft_social',campaign:'winter-service'}];
const day='2026-12-04';
function makeTemp(){return fs.mkdtempSync(path.join(os.tmpdir(),'c001-metrics-test-'))}
function requestFor(payload,{method='POST',url='/__client001/measure',headers={}}={}){
 const data=typeof payload==='string'?payload:JSON.stringify(payload);
 const req=Readable.from([Buffer.from(data,'utf8')]);
 req.method=method;req.url=url;req.headers={
  host,origin:'https://'+host,'content-type':'application/json',...headers};
 const res={status:null,headers:null,writeHead(status,head){this.status=status;this.headers=head},end(){}};
 return {req,res};
}
async function post(handler,payload,options={}){
 const {req,res}=requestFor(payload,options);
 await handler(req,res);
 return res;
}
test('feature defaults OFF without opening or creating a measurement store',async()=>{
 const root=makeTemp(),state=path.join(root,'not-created');
 try{
  const handle=createMeasurementHandler({enabled:false,stateDir:state});
  assert.equal((await post(handle,event)).status,404);
  assert.equal(fs.existsSync(state),false);
  assert.throws(()=>createMeasurementHandler({enabled:true,stateDir:state}),
   /invalid_exact_host/);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
test('approved sandbox handler records only aggregate page/CTA counters, not raw request metadata',async()=>{
 const root=makeTemp(),state=path.join(root,'private');
 try{
  const handle=createMeasurementHandler({enabled:true,approvedHost:host,stateDir:state,
   campaigns,clock:()=>new Date('2026-12-04T17:00:00Z')});
  assert.equal((await post(handle,event,{headers:{
   'user-agent':'SENSITIVE USER AGENT','x-forwarded-for':'203.0.113.1',
   referer:'https://other.example/private?phone=5555551212'
  }})).status,204);
  assert.equal((await post(handle,event)).status,204);
  assert.equal((await post(handle,{...event,stage:'cta_intent'})).status,204);
  const rows=readMeasurementRows({stateDir:state,month:'2026-12'});
  assert.equal(rows.length,2);
  assert.equal(rows.find(x=>x.stage==='page_visit').count,2);
  assert.equal(rows.find(x=>x.stage==='cta_intent').count,1);
  const report=renderMonthlyImpact({month:'2026-12',webRows:rows});
  assert.match(report,/Page-view signals.*2/);
  assert.match(report,/CTA intent signals.*1/);
  assert.match(report,/paid services: Not evidenced/);
  assert.ok(rows.every(x=>x.evidence==='technical'&&x.source_type==='web'));
  const content=fs.readFileSync(path.join(state,'aggregate-'+day+'.json'),'utf8');
  for(const secret of ['203.0.113.1','5555551212','SENSITIVE USER AGENT',
   'referer','user-agent','x-forwarded-for','cookie','session','payment'])
   assert.equal(content.includes(secret),false,secret);
  assert.equal(fs.statSync(state).mode&0o777,0o700);
  assert.equal(fs.statSync(path.join(state,'aggregate-'+day+'.json')).mode&0o777,0o600);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
test('reject forged sources, revenue events and visitor PII at the boundary',async()=>{
 const root=makeTemp(),state=path.join(root,'private');
 try{
  const handle=createMeasurementHandler({enabled:true,approvedHost:host,stateDir:state,campaigns});
  for(const invalid of [
   {...event,stage:'completed_paid'}, {...event,phone:'5551212'},
   {...event,customer_id:'123'}, {...event,source:'referral'},
   {...event,campaign:'unapproved'}, {...event,campaign:'../secret'},
   {...event,count:99},{...event,amount_cents:15000}
  ])assert.equal((await post(handle,invalid)).status,400);
  assert.equal((await post(handle,'not json')).status,400);
  assert.equal((await post(handle,'x'.repeat(513))).status,413);
  assert.equal((await post(handle,event,{headers:{host:'other.invalid'}})).status,403);
  assert.equal((await post(handle,event,{headers:{origin:'https://other.invalid'}})).status,403);
  assert.equal((await post(handle,event,{headers:{'sec-fetch-site':'cross-site'}})).status,403);
  assert.equal((await post(handle,event,{headers:{'content-type':'text/plain'}})).status,415);
  assert.equal((await post(handle,event,{url:'/other'})).status,404);
  assert.equal(readMeasurementRows({stateDir:state,month:'2026-12'}).length,0);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
test('global admission throttles without IP addresses, and does not imply unique visitors',async()=>{
 const root=makeTemp(),state=path.join(root,'private');
 try{
  const handle=createMeasurementHandler({enabled:true,approvedHost:host,stateDir:state,
   campaigns,maxEventsPerMinute:1,clock:()=>new Date('2026-12-04T17:00:00Z')});
  assert.equal((await post(handle,event)).status,204);
  assert.equal((await post(handle,event)).status,429);
  assert.equal(readMeasurementRows({stateDir:state,month:'2026-12'})[0].count,1);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
test('private state requires strict directory and file protections',async()=>{
 const root=makeTemp(),state=path.join(root,'private');
 try{
  fs.mkdirSync(state,{mode:0o755});
  assert.throws(()=>createMeasurementHandler({enabled:true,approvedHost:host,stateDir:state}),/private_state_directory_not_secure/);
  fs.chmodSync(state,0o700);
  assert.equal(readMeasurementRows({stateDir:state,month:'2026-12'}).length,0);
  assert.throws(()=>readMeasurementRows({stateDir:state,month:'2026-13'}),/invalid_month/);
  assert.throws(()=>createMeasurementHandler({enabled:true,approvedHost:host,stateDir:'/' }),/private_state_dir_required/);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
test('bounded retention deletes only dated client aggregate files, never other files',async()=>{
 const root=makeTemp(),state=path.join(root,'private');
 try{
  const old=createMeasurementHandler({enabled:true,approvedHost:host,stateDir:state,
   campaigns,clock:()=>new Date('2026-10-01T12:00:00Z')});
  assert.equal((await post(old,event)).status,204);
  fs.writeFileSync(path.join(state,'operator-note.txt'),'preserve',{mode:0o600});
  assert.equal(pruneAggregates(state,'2026-12-04',31),1);
  assert.equal(fs.readFileSync(path.join(state,'operator-note.txt'),'utf8'),'preserve');
  assert.deepEqual(readMeasurementRows({stateDir:state,month:'2026-10'}),[]);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
test('campaign links are drafts for exact approved host and never redirect or report sales',()=>{
 const x=draftCampaignLink({baseUrl:'https://'+host+'/services/',approvedHost:host,
  source:'evercraft_social',campaign:'winter-service'});
 assert.equal(x.state,'DRAFT_DO_NOT_PUBLISH');
 assert.equal(x.customer_action_observed,false);
 assert.equal(new URL(x.url).searchParams.get('utm_campaign'),'winter-service');
 assert.throws(()=>draftCampaignLink({baseUrl:'https://attacker.invalid',approvedHost:host,
  source:'evercraft_social',campaign:'winter-service'}),/unapproved_destination/);
 assert.throws(()=>draftCampaignLink({baseUrl:'http://'+host,approvedHost:host,
  source:'evercraft_social',campaign:'winter-service'}),/unapproved_destination/);
 assert.throws(()=>draftCampaignLink({baseUrl:'https://'+host+'/?utm_source=thirdparty',
  approvedHost:host,source:'evercraft_social',campaign:'winter-service'}),/preexisting_utm_values/);
 assert.throws(()=>validateBeacon({...event,email:'private@example.com'},campaigns),/unexpected_beacon_fields/);
});
test('monthly report preserves unknown outcomes and prohibits fabricated commission',()=>{
 const noEvidence=renderMonthlyImpact({month:'2026-12'});
 assert.match(noEvidence,/Page-view signals.*Not evidenced/);
 assert.match(noEvidence,/paid services: Not evidenced/);
 assert.match(noEvidence,/Evercraft performance-based fee: NOT ESTABLISHED/);
 const owner={day,source:'unknown',source_type:'owner_aggregate',stage:'completed_paid',
  count:2,evidence:'client_reported',amount_cents:30000,currency:'USD',evidence_ref:'reported-dec'};
 const web={day,source:'evercraft_social',campaign:'winter-service',source_type:'web',
  stage:'cta_intent',count:9,evidence:'technical',evidence_ref:'aggregate-00000000'};
 const txt=renderMonthlyImpact({month:'2026-12',ownerRows:[owner],webRows:[web]});
 assert.match(txt,/CTA intent signals.*9/);
 assert.match(txt,/paid services: 2/);
 assert.match(txt,/\$300\.00 \(not independently attributable\)/);
 assert.match(txt,/Evercraft verified incremental revenue: NOT ESTABLISHED/);
 assert.doesNotMatch(txt,/confirmed incremental|proved sales lift/i);
});

test('monthly impact report reconciles coded first paid outcomes without inventing commission',()=>{
 const owner={day:'2026-12-17',source:'evercraft_social',
  source_type:'owner_aggregate',stage:'completed_paid',
  first_time_only:true,source_signal:'owner_reported_campaign',
  campaign:'fb-reel',count:2,amount_cents:19000,currency:'USD',
  evidence:'client_reported',evidence_ref:'synthetic-owner-summary'};
 const txt=renderMonthlyImpact({month:'2026-12',ownerRows:[owner]});
 assert.match(txt,/Owner-supported FIRST paid visits: 2/);
 assert.match(txt,/ASSOCIATED with coded campaigns: 2/);
 assert.match(txt,/Owner-supported associated gross sales: \\$190\\.00/);
 assert.match(txt,/Evercraft verified incremental revenue: NOT ESTABLISHED/);
 assert.match(txt,/Evercraft performance-based fee: NOT ESTABLISHED/);
 const blank=renderMonthlyImpact({month:'2026-12'});
 assert.match(blank,/Owner-supported FIRST paid visits: Not evidenced/);
 assert.match(blank,/ASSOCIATED with coded campaigns: Not evidenced/);
});
