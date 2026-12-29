import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {planCompanyHeartbeat,validateCompanyLanes,projectCompanyMissionReviewCounts} from '../systemia/organism/kaidance-company-heartbeat.mjs';
import {runCompanyHeartbeat,sourceFingerprint,runResidentEventSources} from '../systemia/organism/kaidance-company-heartbeat-runner.mjs';
import {runRegionalEventReview} from '../systemia/events/event-opportunity-regional-review-runner.mjs';
const products=JSON.parse(fs.readFileSync('registry/public-products.json','utf8'));
const supervisor=JSON.parse(fs.readFileSync('systemia/core/resident-services.json','utf8'));
const lanes=JSON.parse(fs.readFileSync('registry/kaidance-company-lanes.v1.json','utf8'));
const now=new Date('2026-11-21T16:00:00.000Z');
const fingerprint='sha256:'+'b'.repeat(64);
test('Kaidance company catalog identifies all existing products, actual services and unbound lanes',()=>{
 const validated=validateCompanyLanes(lanes,products,supervisor);
 assert.equal(validated.catalogKeys.length,products.products.length);
 assert.equal(validated.serviceKeys.length,supervisor.services.length);
 const first=planCompanyHeartbeat({manifest:lanes,products,supervisor,now,
  worldsFingerprint:fingerprint,proof:{status:'not_run',executed:false}});
 assert.equal(first.report.company_portfolio.public_products,products.products.length);
 assert.equal(first.report.company_portfolio.resident_services_configured,supervisor.services.length);
 assert.equal(first.report.company_portfolio.registered_lanes,lanes.lanes.length);
 assert.ok(first.report.company_portfolio.products_discovered_without_named_lane>0);
 assert.equal(first.report.advancement.code_changes,0);
 assert.equal(first.report.advancement.autonomous_development_workers_launched,0);
 assert.equal(first.snapshot.counts.admitted,0);
 assert.equal(first.snapshot.schema,'evercraft.kaidance.mission-snapshot.v1');
 assert.equal(first.snapshot.counts.held,0);
 assert.ok(first.snapshot.counts.scanned>=first.snapshot.counts.changed);
});
test('Kaidance never turns an unchanged heartbeat into engineering progress',()=>{
 const first=planCompanyHeartbeat({manifest:lanes,products,supervisor,now,
  worldsFingerprint:fingerprint,proof:{status:'passed',executed:true}});
 const duplicate=planCompanyHeartbeat({manifest:lanes,products,supervisor,previous:first.state,
  now:new Date(now.getTime()+20000),worldsFingerprint:fingerprint});
 assert.equal(duplicate.duplicate,true);
 const next=planCompanyHeartbeat({manifest:lanes,products,supervisor,previous:first.state,
  now:new Date(now.getTime()+300000),worldsFingerprint:fingerprint,proof:{status:'fresh_prior_evidence',executed:false}});
 assert.equal(next.duplicate,false);
 assert.equal(next.snapshot.counts.changed,0);
 assert.equal(next.report.advancement.read_only_worlds_proof_run,false);
 assert.equal(next.report.lanes.find(x=>x.lane_key==='worlds').source_proof.tests_verified,false);
 assert.equal(next.state.worlds_last_verified_at,now.toISOString());
});
test('Unsafe authority, unknown products and duplicate claims fail closed',()=>{
 for(const mutate of [
  m=>{m.automatic_production_mutations=true},
  m=>{m.lanes[0].mode='deploy_code'},
  m=>{m.lanes.find(l=>l.lane_key==='worlds').source_files=['../../private/key']},
  m=>{m.lanes.find(l=>l.lane_key==='revenue').products=['nonexistent-product']},
  m=>{m.lanes.push({...m.lanes.find(l=>l.lane_key==='worlds')})},
  m=>{m.lanes.find(l=>l.lane_key==='commercial-studio').products.push(m.lanes.find(l=>l.lane_key==='revenue').products[0])}
 ]){
  const bad=structuredClone(lanes);mutate(bad);
  assert.throws(()=>validateCompanyLanes(bad,products,supervisor));
 }
});
test('Company source fingerprint is deterministic and rejects missing or unsafe inputs',()=>{
 const f=lanes.lanes.find(x=>x.lane_key==='worlds').source_files;
 assert.match(sourceFingerprint('.',f),/^sha256:[a-f0-9]{64}$/);
 assert.equal(sourceFingerprint('.',f),sourceFingerprint('.',[...f].reverse()));
 assert.throws(()=>sourceFingerprint('.', ['../private/secret']));
 assert.throws(()=>sourceFingerprint('.',['public/worlds/missing-file']));
});
test('Runner writes local private receipts; no worker, deployment, or code write is implied',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kaidance-company-proof-'));
 try{
  const first=runCompanyHeartbeat({root:'.',outDir:dir,now,proveWorlds:false});
  assert.equal(first.duplicate,false);
  assert.equal(first.report.proof.status,'due_not_executed');
  const latest=JSON.parse(fs.readFileSync(path.join(dir,'latest.json'),'utf8'));
  const snapshot=JSON.parse(fs.readFileSync(path.join(dir,'mission-snapshot.json'),'utf8'));
  const queue=JSON.parse(fs.readFileSync(path.join(dir,'queue.json'),'utf8'));
  assert.equal(latest.advancement.code_changes,0);
  assert.equal(queue.execution_authorized,false);
  assert.equal(snapshot.counts.admitted,0);
  const nextAction=JSON.parse(fs.readFileSync(path.join(dir,'next-action.json'),'utf8'));
  const nextSnapshot=JSON.parse(fs.readFileSync(path.join(dir,'next-action-mission-snapshot.json'),'utf8'));
  assert.equal(nextAction.schema,'evercraft.kaidance.next-action.v1');
  assert.equal(nextAction.execution_performed,false);
  assert.equal(nextSnapshot.counts.admitted,0);
  assert.equal(fs.statSync(path.join(dir,'next-action-state.json')).mode&0o777,0o600);
  assert.equal(fs.statSync(path.join(dir,'state.json')).mode&0o777,0o600);
  assert.equal(runCompanyHeartbeat({root:'.',outDir:dir,now,proveWorlds:true}).duplicate,true);
  const next=runCompanyHeartbeat({root:'.',outDir:dir,now:new Date(now.getTime()+300000),
   proveWorlds:true,spawn:()=>({status:0,error:null})});
  assert.equal(next.report.proof.status,'passed');
  assert.equal(next.report.proof.executed,true);
  assert.equal(next.report.advancement.read_only_worlds_proof_passed,true);
  assert.equal(next.report.advancement.autonomous_development_workers_launched,0);
  assert.equal(next.mission_snapshot.counts.admitted,0);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});


test('company heartbeat surfaces a verified existing checkout handoff, without performing it',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'kaidance-next-action-integration-'));
 const out=path.join(root,'kaidance-company-heartbeat');
 const offer=path.join(root,'kaidance-offer-checkout');
 const at=new Date('2026-11-22T23:00:00.000Z');
 function save(file,value){
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  fs.writeFileSync(file,JSON.stringify(value)+'\n',{mode:0o600});
 }
 try{
  save(path.join(offer,'latest.json'),{
   schema:'evercraft.kaidance.offer-checkout-heartbeat.v1',
   observed_at:at.toISOString(),readiness:'exact_link_candidates_verified',
   changes_to_stripe_tax_settings:0,sensitive_provider_data_exported:false});
  save(path.join(offer,'actions.json'),{
   schema:'evercraft.payments.kaidance-heartbeat-actions.v1',
   observed_at:at.toISOString(),candidate_count:1,actions:[{kind:'review'}],
   proposed_checkout_placements:[{offer_key:'approved-product'}],
   provider_write_authorized:false,publisher_write_authorized:false});
  const result=runCompanyHeartbeat({root:'.',outDir:out,now:at});
  assert.equal(result.next_action.current_next_action.work_key,'checkout:verified-candidates');
  const sessionReview=result.queue.candidates.find(x=>x.work_key==='aliev:session-freshness-reconcile');
  assert.equal(sessionReview?.priority,1);
  assert.equal(sessionReview.execution_authorized,false);
  assert.equal(result.report.aliev_session_continuity.live_source_refresh_verified,false);
  const sessionAction=result.next_action.candidates.find(x=>x.work_key===sessionReview.work_key);
  assert.equal(sessionAction?.priority,3.5);
  assert.equal(sessionAction.dispatch_authorized,false);
  assert.equal(result.next_action.execution_performed,false);
  assert.equal(result.next_action.checkout_mutations,0);
  const next=JSON.parse(fs.readFileSync(path.join(out,'next-action.json'),'utf8'));
  assert.equal(next.decision_ref,result.next_action.decision_ref);
  assert.equal(JSON.parse(fs.readFileSync(
    path.join(out,'next-action-mission-snapshot.json'),'utf8')).counts.admitted,0);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});

test('existing heartbeat admits up to six official event reviews without repeating outreach or fabricating client work',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'kaidance-event-scout-'));
 const out=path.join(root,'kaidance-company-heartbeat');
 const scout=path.join(root,'event-opportunity-scout');
 const at=new Date('2026-11-25T22:00:00.000Z');
 const id='event:'+'a'.repeat(20);
 const candidate={opportunity_key:id,
  source_url:'https://www.find-tender.service.gov.uk/Notice/012345-2026',
  outreach_authorized:false,dispatch_authorized:false,
  buyer_contact_verified:false,revenue_confirmed:false,
  deadline:'2026-12-15T00:00:00.000Z'};
 fs.mkdirSync(scout,{recursive:true,mode:0o700});
 try{
  fs.writeFileSync(path.join(scout,'state.json'),JSON.stringify({
   schema:'evercraft.events.opportunity-scout-state.v1',
   last_attempt_ms:at.getTime(),last_success_at:at.toISOString(),
   observation:{schema:'evercraft.events.opportunity-review.v1',
    candidates:[candidate,{...candidate,opportunity_key:'event:'+'b'.repeat(20)},
     {...candidate,opportunity_key:'event:'+'c'.repeat(20),
      source_url:'https://www.find-tender.service.gov.uk.attacker.example/Notice/123'}]}
  }),{mode:0o600});
  const result=runCompanyHeartbeat({root:'.',outDir:out,now:at,proveWorlds:false});
  const events=result.queue.candidates.filter(c=>c.lane_key==='events');
  assert.equal(events.length,2);
  assert.equal(events[0].outreach_authorized,false);
  assert.equal(events[0].dispatch_authorized,false);
  assert.equal(events[0].authority,'founder_review_required');
  assert.equal(result.report.event_discovery.candidates_for_review,2);
  assert.equal(result.report.event_discovery.any_buyer_contact,false);
  assert(result.next_action.candidates.some(x=>x.work_key===id));
  assert.equal(result.next_action.execution_performed,false);
  assert.equal(result.next_action.customer_contacts,0);
  assert.equal(runCompanyHeartbeat({root:'.',outDir:out,now:at}).duplicate,true);
  const stale=runCompanyHeartbeat({root:'.',outDir:out,
   now:new Date(at.getTime()+9*3600000)});
  assert.equal(stale.report.event_discovery.candidates_for_review,0);
  assert.equal(stale.queue.candidates.some(x=>x.lane_key==='events'),false);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});

test('US SAM event source is admitted as founder-review only, quarantined when stale',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'kaidance-us-event-scout-'));
 const out=path.join(root,'kaidance-company-heartbeat');
 const dir=path.join(root,'event-opportunity-us-sam');
 const at=new Date('2026-11-25T22:00:00.000Z');
 const id='a'.repeat(32);
 const item={opportunity_key:'event:'+'b'.repeat(20),source:'us_sam_public_v2',
  source_url:'https://sam.gov/opp/'+id+'/view',
  outreach_authorized:false,dispatch_authorized:false,buyer_contact_verified:false,
  revenue_confirmed:false,deadline:'2026-12-20T00:00:00.000Z'};
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 try{
  fs.writeFileSync(path.join(dir,'state.json'),JSON.stringify({
   schema:'evercraft.events.us-sam-scout-state.v1',last_attempt_ms:at.getTime(),
   last_success_at:at.toISOString(),
   observation:{schema:'evercraft.events.us-sam-review.v1',candidates:[item,
    {...item,opportunity_key:'event:'+'c'.repeat(20),source_url:'https://sam.gov.evil.example/opp/'+id+'/view'}]}
  }),{mode:0o600});
  const r=runCompanyHeartbeat({root:'.',outDir:out,now:at});
  assert.equal(r.report.event_discovery.candidates_for_review,1);
  assert.equal(r.report.event_discovery.us_source_status,'read_only_us_review_candidates');
  const candidates=r.queue.candidates.filter(c=>c.lane_key==='events');
  assert.equal(candidates.length,1);
  assert.equal(candidates[0].source_region,'United States');
  assert.equal(candidates[0].outreach_authorized,false);
  assert.equal(candidates[0].dispatch_authorized,false);
  assert.equal(r.next_action.candidates.some(x=>x.work_key===item.opportunity_key),true);
  assert.equal(r.next_action.execution_performed,false);
  assert.equal(r.next_action.customer_contacts,0);
  const stale=runCompanyHeartbeat({root:'.',outDir:out,
   now:new Date(at.getTime()+9*3600000)});
  assert.equal(stale.report.event_discovery.us_source_status,'us_source_stale');
  assert.equal(stale.queue.candidates.filter(c=>c.lane_key==='events').length,0);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});

test('reviewed Oregon tender evidence joins Kaidance queue without external actions or evergreen freshness',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'kaidance-regional-review-'));
 const out=path.join(root,'kaidance-company-heartbeat');
 const intake=path.join(root,'event-opportunity-regional');
 const at=new Date('2026-11-26T07:45:00.000Z');
 try{
  const admitted=runRegionalEventReview({rootDir:'.',outDir:intake,now:at});
  assert.equal(admitted.candidate_count,2);
  const result=runCompanyHeartbeat({root:'.',outDir:out,now:at});
  const candidates=result.queue.candidates.filter(x=>x.source_region==='Oregon, USA');
  assert.equal(candidates.length,2);
  assert.equal(result.report.event_discovery.regional_source_status,'regional_manual_review_only');
  assert.equal(result.report.event_discovery.regional_crawl_performed,false);
  assert(candidates.every(x=>x.outreach_authorized===false));
  assert(candidates.every(x=>x.dispatch_authorized===false));
  assert(candidates.every(x=>x.prior_outreach_history_checked===false));
  assert.equal(result.queue.execution_authorized,false);
  assert(result.next_action.candidates.some(x=>x.lane_key==='events'&&
   x.evidence_ref.includes('oregonbuys.gov/bso/external/bidDetail.sda')));
  assert.equal(result.next_action.customer_contacts,0);
  const stale=runCompanyHeartbeat({root:'.',outDir:out,now:new Date(at.getTime()+20*60000)});
  assert.equal(stale.report.event_discovery.regional_source_status,'regional_receipt_stale');
  assert.equal(stale.queue.candidates.filter(x=>x.source_region==='Oregon, USA').length,0);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});

test('existing company tick reconciles owner-private R&D once, without publishing its records',()=>{
 const state=fs.mkdtempSync(path.join(os.tmpdir(),'kaidance-rd-company-'));
 const out=path.join(state,'company'),rd=path.join(state,'kaidance-rd-continuity'),goals=path.join(state,'goals');
 const secret='SYNTHETIC_PRIVATE_MISSION_01';
 try{
  fs.mkdirSync(rd,{mode:0o700});fs.mkdirSync(goals,{mode:0o700});
  const save=(file,value)=>fs.writeFileSync(file,JSON.stringify(value),{mode:0o600});
  const receiptAt=new Date(now.getTime()-60000).toISOString();
  const row={mission_id:secret,admission_state:'admitted',disposition:'active',owner:'PRIVATE_OWNER',
   receipt_sla_seconds:3600,next_action:{description:'PRIVATE_NEXT_ACTION',due_at:new Date(now.getTime()+3600000).toISOString()},
   last_work_receipt:{ref:'PRIVATE_RECEIPT',observed_at:receiptAt},
   goal_binding:{goal_key:'goal-a',work_key:'work-a',state_relpath:'goals/a.json'}};
  const file=path.join(rd,'mission-export.json');
  save(file,{schema:'evercraft.systemia.rd-continuity-export.v1',scope:'all_rd',coverage_complete:true,
   exported_at:now.toISOString(),priority_mission_ids:[secret],missions:[row]});
  save(path.join(goals,'a.json'),{schema:'evercraft.goal.state.v1',mission_key:secret,goal_key:'goal-a',revision:3,
   tasks:[{mission_key:secret,goal_key:'goal-a',work_key:'work-a',status:'complete',last_result:'complete',attempt:1,
    receipt_refs:['PRIVATE_RECEIPT'],updated_at:receiptAt}]});
  const first=runCompanyHeartbeat({root:'.',outDir:out,now,rdContinuityEnabled:true});
  assert.equal(first.report.research_continuity.status,'private_reconciled');
  const privateFile=path.join(rd,'latest.json');
  const before=fs.readFileSync(privateFile,'utf8');
  assert.equal(JSON.parse(before).counts.goal_checkpoints_matched,1);
  assert.equal(first.mission_snapshot.counts.admitted,0);
  for(const f of ['latest.json','queue.json','mission-snapshot.json','next-action.json','state.json']){
   assert.doesNotMatch(fs.readFileSync(path.join(out,f),'utf8'),/SYNTHETIC_PRIVATE_MISSION|PRIVATE_OWNER|PRIVATE_NEXT_ACTION|PRIVATE_RECEIPT/);
  }
  fs.unlinkSync(file);
  assert.equal(runCompanyHeartbeat({root:'.',outDir:out,now,rdContinuityEnabled:true}).duplicate,true);
  assert.equal(fs.readFileSync(privateFile,'utf8'),before);
  const next=runCompanyHeartbeat({root:'.',outDir:out,now:new Date(+now+300000),rdContinuityEnabled:true});
  assert.equal(next.report.research_continuity.status,'held');
  assert.equal(JSON.parse(fs.readFileSync(privateFile,'utf8')).missions,null);
  assert.equal(next.mission_snapshot.counts.admitted,0);
 }finally{fs.rmSync(state,{recursive:true,force:true})}
});


test('owned resident runs event sources in existing private sibling roots; CI and duplicate pulses do not poll',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'kaidance-resident-events-'));
 try{
  const outDir=path.join(root,'kaidance-company-heartbeat'),now=new Date('2026-11-26T19:00:00Z');
  const seen=[];
  const uk=async x=>{seen.push(['uk',x]);return {status:'mock_uk'}};
  const us=async x=>{seen.push(['us',x]);throw Error('private error must not leak')};
  const regional=x=>{seen.push(['regional',x]);return {status:'mock_regional'}};
  const cfg={root:'.',outDir,now,uk,us,regional,apiKey:'test_key_never_logged'};
  assert.equal((await runResidentEventSources(cfg)).status,'not_admitted');
  assert.equal((await runResidentEventSources({...cfg,enabled:true,githubActions:true})).status,'not_admitted');
  assert.equal(seen.length,0);
  const r=await runResidentEventSources({...cfg,enabled:true});
  assert.deepEqual(r.sources,[{key:'uk',status:'mock_uk'},{key:'us',status:'held_source_failure'},{key:'regional',status:'mock_regional'}]);
  assert.equal(seen[0][1].outDir,path.join(root,'event-opportunity-scout'));
  assert.equal(seen[0][1].live,true);
  assert.equal(seen[1][1].outDir,path.join(root,'event-opportunity-us-sam'));
  assert.equal(seen[2][1].outDir,path.join(root,'event-opportunity-regional'));
  assert.equal(JSON.stringify(r).includes(cfg.apiKey),false);
  fs.mkdirSync(outDir);
  fs.writeFileSync(path.join(outDir,'state.json'),JSON.stringify({tick:Math.floor(now.getTime()/300000)}),{mode:0o600});
  assert.equal((await runResidentEventSources({...cfg,enabled:true})).status,'duplicate_or_clock_rollback');
  assert.equal(seen.length,3);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});

// FindMyPart remains commercial P0 on the existing private company clock.
test('FindMyPart P0 is named once in the existing 300-second company inventory without a new executor',()=>{
 const matches=lanes.lanes.filter(lane=>(lane.products||[]).includes('findmypart'));
 assert.equal(matches.length,1);
 const lane=matches[0];
 assert.equal(lane.lane_key,'findmypart-p0');
 assert.equal(lane.priority,0);
 assert.equal(lane.cadence_seconds,300);
 assert.equal(lane.mode,'observe_existing_workflows');
 assert.deepEqual(lane.services,[]);
 assert.equal(lanes.automatic_production_mutations,false);
 const inventory=validateCompanyLanes(lanes,products,supervisor);
 assert.equal(inventory.claimedProducts.has('findmypart'),true);
 const result=planCompanyHeartbeat({manifest:lanes,products,supervisor,now,
  worldsFingerprint:fingerprint,proof:{status:'not_run',executed:false}});
 const row=result.report.lanes.filter(item=>item.lane_key==='findmypart-p0');
 assert.equal(row.length,1);
 assert.equal(row[0].product_count,1);
 assert.equal(row[0].service_count,0);
 assert.equal(row[0].worker_verified,false);
 assert.equal(result.report.company_portfolio.products_not_yet_named.includes('findmypart'),false);
 assert.equal(result.report.advancement.autonomous_development_workers_launched,0);
 assert.equal(result.snapshot.counts.admitted,0);
});

test('FindMyPart P0 inventory does not claim verified commercial execution on later ticks',()=>{
 const first=planCompanyHeartbeat({manifest:lanes,products,supervisor,now,
  worldsFingerprint:fingerprint,proof:{status:'not_run',executed:false}});
 const second=planCompanyHeartbeat({manifest:lanes,products,supervisor,
  previous:first.state,now:new Date(now.getTime()+300000),
  worldsFingerprint:fingerprint,proof:{status:'not_run',executed:false}});
 assert.equal(second.duplicate,false);
 assert.equal(second.report.lanes.find(l=>l.lane_key==='findmypart-p0').worker_verified,false);
 assert.equal(second.report.advancement.production_deployments,0);
 assert.equal(second.snapshot.counts.admitted,0);
});

test('company runner consumes a private commercial checkpoint only when explicitly admitted',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'kaidance-commercial-review-'));
 const directory=path.join(root,'discovery'),out=path.join(root,'company');
 const at=new Date('2026-11-28T16:00:00Z'),ts='2026-11-28T15:55:00Z';
 const fixture={schema:'evercraft.kaidance.discovery-checkpoint.v1',last_cycle_at:ts,
  receipt:{schema:'evercraft.kaidance.discovery-checkpoint-receipt.v1',observed_at:ts,
   qualified_count:0,send_performed:false,crm_write_performed:false,
   sources:[{source:'uk',state:'observed',candidates:1}]},
  records:[{candidate_ref:'uk:abc',source_url:'https://www.find-tender.service.gov.uk/Notice/123456-2026',
   buyer:'PRIVATE_FIXTURE_BUYER',title:'Website technical SEO audit',deadline:'2026-12-03T12:00:00Z',
   deadline_timezone:null,stage:'research_required',qualified:false,contact_authorized:false,last_seen_at:ts}]};
 const options={root:'.',buyerDiscoveryDirectory:directory,now:at,proveWorlds:false};
 try{
  fs.mkdirSync(directory,{mode:0o700});
  fs.writeFileSync(path.join(directory,'checkpoint.json'),JSON.stringify(fixture),{mode:0o600});
  const off=runCompanyHeartbeat({...options,outDir:path.join(root,'off')});
  assert.equal(off.report.commercial_demand.state,'not_admitted');
  assert.equal(off.queue.candidates.some(x=>x.work_key.startsWith('commercial-demand:')),false);
  const on=runCompanyHeartbeat({...options,outDir:out,revenuePulseEnabled:true});
  assert.equal(on.report.commercial_demand.state,'checkpoint_reconciled');
  assert.equal(on.report.commercial_demand.matched,1);
  assert.equal(on.report.commercial_demand.queued,1);
  const rows=on.queue.candidates.filter(x=>x.work_key.startsWith('commercial-demand:'));
  assert.equal(rows.length,1);
  assert.equal(rows[0].execution_authorized,false);
  assert.equal(rows[0].outreach_authorized,false);
  assert.equal(rows[0].application_authorized,false);
  assert.equal(rows[0].payment_verified,false);
  assert.ok(on.next_action.candidates.some(x=>x.work_key===rows[0].work_key&&x.dispatch_authorized===false));
  assert.equal(on.next_action.customer_contacts,0);
  for(const name of ['latest.json','queue.json','next-action.json']){
   assert.ok(!fs.readFileSync(path.join(out,name),'utf8').includes('PRIVATE_FIXTURE_BUYER'));
  }
  assert.equal(runCompanyHeartbeat({...options,outDir:out,revenuePulseEnabled:true}).duplicate,true);
  const stale=runCompanyHeartbeat({...options,outDir:out,revenuePulseEnabled:true,
   now:new Date(at.getTime()+65*60000)});
  assert.equal(stale.report.commercial_demand.state,'checkpoint_or_portfolio_held');
  assert.equal(stale.queue.candidates.some(x=>x.work_key.startsWith('commercial-demand:')),false);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});

import {SystemiaMissionPublisher} from '../systemia/organism/mission-publisher.mjs';
test('company review accounting preserves held backlog and zero source delta through the actual publisher',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'company-review-envelope-'));
 try{
  const config=path.join(root,'sources.json'),ledger=path.join(root,'ledger.json');
  const file=path.join(root,'snapshot.json');
  fs.writeFileSync(config,JSON.stringify({schema:'evercraft.kaidance.mission-fabric-config.v1',sources:[{source_key:'company',path:'snapshot.json',required:true}]}));
  const accepted=[];
  const publisher=new SystemiaMissionPublisher({yard:{async pushMissionSnapshot(id,{snapshot}){accepted.push(snapshot);return {receipt_hash:'sha256:'+'a'.repeat(64)}}},deploymentId:'synthetic',configPath:config,allowedRoot:root,ledgerPath:ledger});
  for(const raw of [{scanned:94,changed:0,admitted:0,held:11},{scanned:99,changed:0,admitted:0,held:3},{scanned:1,changed:0,admitted:0,held:3},{scanned:9,changed:5,admitted:0,held:3},{scanned:9,changed:0,admitted:0,held:0}]){
   const snapshot={schema:'evercraft.kaidance.mission-snapshot.v1',snapshot_ref:JSON.stringify(raw),observed_at:now.toISOString(),evidence_refs:[]};
   fs.writeFileSync(file,JSON.stringify({...snapshot,counts:raw}));
   if(raw.held>raw.changed){
    const rejected=await publisher.syncOnce(now);
    assert.equal(rejected.sources[0].status,'hold_pushed');
   }
   const projection=projectCompanyMissionReviewCounts(raw);
   assert.equal(projection.counts.held,raw.held);
   assert.equal(projection.counts.admitted,0);
   assert.equal(projection.count_accounting.source_changed,raw.changed);
   assert.equal(projection.count_accounting.source_scanned,raw.scanned);
   assert.equal(projection.count_accounting.engineering_progress_implied,false);
   fs.writeFileSync(file,JSON.stringify({...snapshot,...projection}));
   const published=await publisher.syncOnce(now);
   assert.equal(published.sources[0].status,'pushed');
   assert.deepEqual(accepted.at(-1).counts,projection.counts);
   assert.deepEqual(accepted.at(-1).count_accounting,projection.count_accounting);
   assert.equal(publisher.ledger.published.company.synthetic_hold_reason,undefined);
  }
  for(const raw of [{scanned:2,changed:0,admitted:1,held:0},{scanned:2,changed:-1,admitted:0,held:0},{scanned:2,changed:0,admitted:0,held:NaN}])assert.throws(()=>projectCompanyMissionReviewCounts(raw));
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});

test('FOREST-001 remains visible on the existing company clock without a new service or authority',()=>{
 const forest=lanes.lanes.filter(x=>x.lane_key==='forest-restoration');
 assert.equal(forest.length,1);
 assert.equal(forest[0].mode,'observe_existing_workflows');
 assert.equal(forest[0].cadence_seconds,300);
 assert.deepEqual(forest[0].services,[]);
 assert.deepEqual(forest[0].products,[]);
 assert.equal(lanes.automatic_production_mutations,false);
 const result=planCompanyHeartbeat({manifest:lanes,products,supervisor,now,worldsFingerprint:fingerprint});
 const row=result.report.lanes.find(x=>x.lane_key==='forest-restoration');
 assert.equal(row.worker_verified,false);
 assert.equal(row.service_count,0);
 assert.equal(result.snapshot.counts.admitted,0);
 assert.equal(result.report.advancement.autonomous_development_workers_launched,0);
 assert.equal(result.report.advancement.production_deployments,0);
 const fmp=lanes.lanes.filter(x=>(x.products||[]).includes('findmypart'));
 assert.equal(fmp.length,1);
 assert.equal(fmp[0].lane_key,'findmypart-p0');
});

test('Circular Recovery required mission survives consecutive company ticks without granting admission',()=>{
 const lane=lanes.lanes.find(x=>x.lane_key==='circular-recovery');
 assert.deepEqual(lane.required_mission_keys,['circular-recovery-research']);
 const first=planCompanyHeartbeat({manifest:lanes,products,supervisor,now,worldsFingerprint:fingerprint});
 const next=planCompanyHeartbeat({manifest:lanes,products,supervisor,previous:first.state,now:new Date(+now+300000),worldsFingerprint:fingerprint});
 for(const tick of [first,next]){
  assert.deepEqual(tick.report.lanes.find(x=>x.lane_key===lane.lane_key).required_mission_keys,lane.required_mission_keys);
  assert.equal(tick.snapshot.counts.admitted,0);
  assert.equal(tick.report.advancement.autonomous_development_workers_launched,0);
 }
 for(const values of [[],['../../private'],['alpha','alpha'],'alpha']){
  const m=structuredClone(lanes);m.lanes.find(x=>x.lane_key===lane.lane_key).required_mission_keys=values;
  assert.throws(()=>validateCompanyLanes(m,products,supervisor));
 }
 const duplicate=structuredClone(lanes);
 duplicate.lanes.find(x=>x.lane_key==='science-research').required_mission_keys=lane.required_mission_keys;
 assert.throws(()=>validateCompanyLanes(duplicate,products,supervisor),/duplicate_required/);
});
