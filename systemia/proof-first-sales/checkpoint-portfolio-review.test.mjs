import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {reviewCheckpoint} from './checkpoint-portfolio-review.mjs';
import {buildScopedPortfolio} from '../saban/revenue-swarm.mjs';
const read=p=>JSON.parse(fs.readFileSync(new URL('../../'+p,import.meta.url),'utf8'));
const ctx={now:new Date('2026-11-28T16:00:00Z'),portfolio:buildScopedPortfolio({catalog:read('public/.well-known/evercraft-machine-catalog.json'),registry:read('registry/catalog.json')}),painIndex:read('public/.well-known/evercraft-pain-index.json')};
const ts='2026-11-28T15:55:00Z';
const c={candidate_ref:'uk:abc',source_url:'https://www.find-tender.service.gov.uk/Notice/123456-2026',buyer:'Fixture agency',title:'Website technical SEO audit',deadline:'2026-12-03T12:00:00Z',deadline_timezone:null,stage:'research_required',qualified:false,contact_authorized:false,last_seen_at:ts};
const cp={schema:'evercraft.kaidance.discovery-checkpoint.v1',last_cycle_at:ts,receipt:{schema:'evercraft.kaidance.discovery-checkpoint-receipt.v1',observed_at:ts,qualified_count:0,send_performed:false,crm_write_performed:false,sources:[{source:'uk',state:'observed',candidates:1}]},records:[c]};
test('fresh official title becomes scoped research only',()=>{const r=reviewCheckpoint(cp,ctx);assert.equal(r.counts.matched,1);assert.equal(r.rows[0].contact_authorized,false);assert.ok(r.rows[0].hypotheses.some(h=>h.key==='audit-center-website-audit-machine-v1'));});
test('held or stale source, spoofed URL, local deadline and closed notice cannot promote',()=>{for(const change of [{last_seen_at:'2026-11-27T15:55:00Z'},{source_url:'https://evil.test/Notice/123456-2026'},{deadline_timezone:'unverified-source-local'},{deadline:'2026-11-27T12:00:00Z'},{contact_authorized:true}])assert.equal(reviewCheckpoint({...cp,records:[{...c,...change}]},ctx).counts.held,1);assert.equal(reviewCheckpoint({...cp,receipt:{...cp.receipt,sources:[{source:'uk',state:'held'}]}},ctx).counts.held,1);});
test('duplicate, stale checkpoint and authority-bearing receipt rejected',()=>{assert.throws(()=>reviewCheckpoint({...cp,records:[c,c]},ctx));assert.throws(()=>reviewCheckpoint(cp,{...ctx,now:new Date('2026-11-29')}));assert.throws(()=>reviewCheckpoint({...cp,receipt:{...cp.receipt,send_performed:true}},ctx));});

test('Canadian admitted destinations and documented CSV timezone',()=>{const x={...c,candidate_ref:'ca:abc',source_url:'https://www.merx.com/public/solicitations/123/abstract'};const p={...cp,receipt:{...cp.receipt,sources:[{source:'ca',state:'observed'}]},records:[x]};assert.equal(reviewCheckpoint(p,ctx).counts.matched,1);const held=reviewCheckpoint({...p,records:[{...x,deadline_timezone:'unverified-source-local'}]},ctx);assert.equal(held.hold_reasons.deadline_needs_verification,1);assert.equal(held.counts.matched,0);const local=reviewCheckpoint({...p,records:[{...x,deadline:'2026-12-03T12:00:00',deadline_timezone:'unverified-source-local'}]},ctx);assert.equal(local.counts.matched,1);assert.equal(local.rows[0].deadline_at,'2026-12-03T17:00:00.000Z');assert.equal(local.rows[0].deadline_evidence.original_deadline_verified,false);assert.equal(local.rows[0].deadline_evidence.raw,'2026-12-03T12:00:00');});

import {projectRevenuePulse,runRevenuePulse} from './kaidance-revenue-pulse.mjs';
import {planKaidanceNextAction} from '../organism/kaidance-next-action.mjs';
test('existing heartbeat commercial pulse nominates matched demand without external authority',()=>{
 const r=projectRevenuePulse({checkpoint:cp,...ctx});
 assert.equal(r.summary.matched,1);assert.equal(r.summary.queued,1);
 assert.equal(r.candidates[0].outreach_authorized,false);
 assert.equal(r.candidates[0].payment_verified,false);
 assert.ok(!JSON.stringify(r).includes('Fixture agency'));
 const at=ctx.now.toISOString(),companyReport={schema:'evercraft.kaidance.company-heartbeat.v1',observed_at:at,commercial_demand:r.summary},
 companyQueue={schema:'evercraft.kaidance.company-heartbeat.queue.v1',observed_at:at,execution_authorized:false,candidates:r.candidates};
 const next=planKaidanceNextAction({now:ctx.now,companyReport,companyQueue});
 assert.equal(next.report.current_next_action.work_key,r.candidates[0].work_key);
 assert.equal(next.report.current_next_action.dispatch_authorized,false);
 assert.equal(next.report.customer_contacts,0);
 const replay=planKaidanceNextAction({now:ctx.now,companyReport,companyQueue,previous:next.state});
 assert.equal(replay.snapshot.counts.changed,0);
 const unsafe=planKaidanceNextAction({now:ctx.now,companyReport,companyQueue:{...companyQueue,candidates:r.candidates.map(x=>({...x,outreach_authorized:true}))}});
 assert.equal(unsafe.report.current_next_action,null);
});
test('commercial heartbeat defaults off, missing source stays held, expired evidence cannot queue',()=>{
 assert.equal(runRevenuePulse().summary.state,'not_admitted');
 assert.equal(runRevenuePulse({enabled:true}).summary.state,'checkpoint_unconfigured');
 assert.throws(()=>projectRevenuePulse({checkpoint:cp,...ctx,now:new Date('2026-11-29T00:00:00Z')}));
 const r=projectRevenuePulse({checkpoint:{...cp,records:[{...c,deadline:'2026-11-27T12:00:00Z'}]},...ctx});
 assert.equal(r.candidates.length,0);
});

test('source-backed unmatched title gets original-notice research instead of disappearing',()=>{
 const r=projectRevenuePulse({checkpoint:{...cp,records:[{...c,title:'Zyzzyva quux frobnication'}]},...ctx});
 assert.equal(r.summary.matched,0);assert.equal(r.summary.queued,1);
 const row=r.candidates[0];assert.equal(row.action,'capture_original_notice_and_extract_scope');
 assert.equal(row.offer_keys.length,0);assert.equal(row.original_deadline_verified,false);
 const at=ctx.now.toISOString(),companyReport={schema:'evercraft.kaidance.company-heartbeat.v1',observed_at:at,commercial_demand:r.summary},
 companyQueue={schema:'evercraft.kaidance.company-heartbeat.queue.v1',observed_at:at,execution_authorized:false,candidates:r.candidates};
 const next=planKaidanceNextAction({now:ctx.now,companyReport,companyQueue});
 assert.equal(next.report.current_next_action.action_key,row.action);
 assert.equal(next.report.current_next_action.dispatch_authorized,false);
});

import {makeCanadaEvidence} from '../revenue-desk/ca-description-evidence.mjs';
test('description-only exact match, integrity hold, legacy compatibility and no text exposure',()=>{
 const x={...c,candidate_ref:'ca:'+'a'.repeat(40),source_url:'https://www.merx.com/public/solicitations/123/abstract?language=EN',title:'General services'};
 const p={...cp,receipt:{...cp.receipt,sources:[{source:'ca',state:'observed'}]},records:[x]};
 assert.equal(reviewCheckpoint(p,ctx).counts.matched,0);
 x.source_evidence=makeCanadaEvidence(x,'Requirement: technical SEO. PRIVATE_FIXTURE_MARKER','');
 const report=reviewCheckpoint(p,ctx);
 assert.equal(report.counts.description_evidence_records,1);assert.equal(report.counts.description_matches,1);
 assert.equal(report.counts.matched,1);assert.equal(report.rows[0].contact_authorized,false);
 const match=report.rows[0].hypotheses.find(h=>h.key==='audit-center-website-audit-machine-v1');
 assert.equal(match.evidence_kind,'official_csv_description');assert.equal(match.description_sha256,x.source_evidence.sha256);
 const pulse=projectRevenuePulse({checkpoint:p,...ctx});assert.equal(pulse.candidates[0].outreach_authorized,false);
 assert.ok(!JSON.stringify(pulse).includes('PRIVATE_FIXTURE_MARKER'));
 x.source_evidence.en='tampered';
 const held=reviewCheckpoint(p,ctx);assert.equal(held.counts.held,1);assert.equal(held.hold_reasons.description_evidence_held,1);assert.equal(held.counts.matched,0);
});

test('P0 parts source evidence can reach existing original-notice research without a payment claim',()=>{
 const x={...c,candidate_ref:'ca:'+'b'.repeat(40),source_url:'https://canadabuys.canada.ca/en/tender-opportunities/tender-notice/parts-fixture',title:'Industrial equipment repair',suggested_lane:'parts-research'};
 x.source_evidence=makeCanadaEvidence(x,'Contractor must source discontinued replacement parts for existing equipment.','');
 const p={...cp,receipt:{...cp.receipt,sources:[{source:'ca',state:'observed'},{source:'uk',state:'observed'}]},records:[c,x]};
 const r=projectRevenuePulse({checkpoint:p,...ctx});
 assert.equal(r.candidates.length,2);assert.equal(r.candidates[0].findmypart_priority,true);
 assert.equal(r.candidates[0].parts_source_clue,true);assert.equal(r.candidates[0].outreach_authorized,false);
 assert.equal(r.candidates[0].payment_verified,false);
});
