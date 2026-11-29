import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCanadaCsv,normalizeCanada,collectCanada} from '../systemia/revenue-desk/ca-buyer-source.mjs';
import {planBuyerResearch} from '../systemia/revenue-desk/buyer-research-plan.mjs';
const now=new Date('2026-11-25T00:00:00Z');
const fields=['title-titre-eng','title-titre-fra','referenceNumber-numeroReference','tenderClosingDate-appelOffresDateCloture','tenderStatus-appelOffresStatut-eng','contractingEntityName-nomEntitContractante-eng','contractingEntityName-nomEntitContractante-fra','noticeURL-URLavis-eng','noticeURL-URLavis-fra','tenderDescription-descriptionAppelOffres-eng','tenderDescription-descriptionAppelOffres-fra'];
const row=['','Production vidéo','example-001','2026-12-12T14:00:00-0500','Open','Example Authority','Autorité exemple','https://canadabuys.canada.ca/en/tender-opportunities/tender-notice/example-001','','','Vidéo, montage et "sous-titres"\nLivraison numérique'];
const encode=r=>r.map(v=>'"'+v.replaceAll('"','""')+'"').join(',');
const csv=(...rows)=>[encode(fields),...rows.map(encode)].join('\r\n');
test('CSV preserves accents, quoted commas, doubled quotes and multiline content',()=>{
 const p=parseCanadaCsv('\uFEFF'+csv(row));
 assert.deepEqual(p.header,fields);assert.deepEqual(p.rows,[row]);
});
test('French demand becomes one deduplicated, unqualified research candidate',()=>{
 const r=normalizeCanada(csv(row,row),{now});
 assert.equal(r.records_observed,2);assert.equal(r.candidates.length,1);
 const c=r.candidates[0];
 assert.equal(c.suggested_lane,'media');assert.equal(c.deadline,'2026-12-12T19:00:00.000Z');
 assert.equal(c.qualified,false);assert.equal(c.contact_authorized,false);
 assert.equal(r.send_performed,false);
 const p=planBuyerResearch({schema:'evercraft.kaidance.discovery-checkpoint.v1',records:r.candidates},{now});
 assert.equal(p.jobs.length,1);assert.equal(p.jobs[0].execution_authorized,false);
});
test('closed, expired, malformed and spoofed notices cannot enter research',()=>{
 for(const [i,v] of [[4,'Closed'],[3,'2026-11-20T14:00:00-0500'],[3,'2026-02-30T14:00:00'],[3,'2026-11-20T14:00:00'],[7,'https://example.test/en/tender-opportunities/test']]){
  const r=[...row];r[i]=v;
  assert.equal(normalizeCanada(csv(r),{now}).candidates.length,0);
 }
});
test('unexpected schema and malformed CSV fail closed',()=>{
 assert.throws(()=>normalizeCanada('unexpected,header\n1,2',{now}),/ca_schema_changed/);
 assert.throws(()=>parseCanadaCsv('a,b\n"unclosed'),/ca_unclosed_quote/);
 assert.throws(()=>parseCanadaCsv('a,b\n1,2,3'),/ca_row_width/);
});
test('collector uses official endpoint and read-only request',async()=>{
 const r=await collectCanada({now,fetchFn:async(url,options)=>{
  assert.equal(url,'https://canadabuys.canada.ca/opendata/pub/openTenderNotice-ouvertAvisAppelOffres.csv');
  assert.equal(options.method,'GET');assert.equal(options.redirect,'error');
  return new Response(csv(row));
 }});
 assert.equal(r.candidates.length,1);
});

test('live-format local deadline is retained without inventing timezone',()=>{
 const local=[...row];local[3]='2026-12-21T14:00:00';
 const r=normalizeCanada(csv(local),{now});
 assert.equal(r.candidates.length,1);
 const c=r.candidates[0];
 assert.equal(c.deadline,local[3]);
 assert.equal(c.deadline_timezone,'unverified-source-local');
 const p=planBuyerResearch({schema:'evercraft.kaidance.discovery-checkpoint.v1',records:r.candidates},{now});
 assert.equal(p.jobs.length,1);
 assert.equal(p.jobs[0].deadline_timezone,'unverified-source-local');
 assert.equal(p.jobs[0].contact_authorized,false);
 assert.equal(p.jobs[0].execution_authorized,false);
});

test('observed procurement destinations are research-only; spoofed destinations are rejected',()=>{
 const allowed=['https://www.merx.com/public/solicitations/4178025905/abstract?language=EN','https://discovery.ariba.com/rfx/23143616','https://portal.us.bn.cloud.ariba.com/dashboard/public/appext/comsapsbncdiscoveryui'];
 const denied=['http://discovery.ariba.com/rfx/23143616','https://discovery.ariba.com.evil.test/rfx/23143616','https://discovery.ariba.com/login','https://user@discovery.ariba.com/rfx/23143616','https://www.merx.com/account'];
 for(const url of [...allowed,...denied]){
  const candidate=[...row];candidate[7]=url;
  const result=normalizeCanada(csv(candidate),{now});
  const expected=allowed.includes(url)?1:0;
  assert.equal(result.candidates.length,expected);
  const plan=planBuyerResearch({schema:'evercraft.kaidance.discovery-checkpoint.v1',records:result.candidates},{now});
  assert.equal(plan.jobs.length,expected);
  for(const job of plan.jobs){assert.equal(job.contact_authorized,false);assert.equal(job.execution_authorized,false);}
 }
});

test('urgent source-local deadlines rank before distant research without certifying timezone',()=>{
 const distant=[...row];distant[2]='example-distant';distant[3]='2029-12-31T16:00:00';
 const urgent=[...row];urgent[2]='example-urgent';urgent[3]='2026-11-30T14:00:00';
 const result=normalizeCanada(csv(distant,row,urgent),{now});
 const p=planBuyerResearch({schema:'evercraft.kaidance.discovery-checkpoint.v1',records:result.candidates},{now});
 assert.equal(p.jobs.length,3);
 assert.equal(p.jobs[0].deadline,urgent[3]);
 assert.equal(p.jobs[0].deadline_timezone,'unverified-source-local');
 assert.equal(p.jobs[2].deadline,distant[3]);
 for(const j of p.jobs){assert.equal(j.contact_authorized,false);assert.equal(j.execution_authorized,false);}
 const later=planBuyerResearch({schema:'evercraft.kaidance.discovery-checkpoint.v1',records:result.candidates},{now:new Date('2026-12-02T00:00:00Z')});
 assert.equal(later.jobs.length,2);
 assert.equal(later.held,1);
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {checkpointCycle} from '../systemia/revenue-desk/buyer-discovery-checkpoint.mjs';
import {runDiscovery} from '../systemia/revenue-desk/buyer-discovery-cycle.mjs';
test('description survives collection, cycle and durable checkpoint; tamper holds',async()=>{
 const x=[...row];x[0]='General services';x[1]='';x[9]='Scope of work: website development. '+ 'x'.repeat(4000);
 const receipt=normalizeCanada(csv(x),{now});const c=receipt.candidates[0];
 assert.equal(c.source_evidence.en.length,3500);assert.equal(c.source_evidence.en_truncated,true);
 assert.equal(c.source_evidence.fr,row[10]);assert.equal(c.source_evidence.fr_truncated,false);
 const sources=[{key:'ca',enabled:true,collect:async()=>receipt}];
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ca-evidence-'));
 try{
  await checkpointCycle({directory:dir,sources,now});
  const cp=JSON.parse(fs.readFileSync(path.join(dir,'checkpoint.json'),'utf8'));
  assert.deepEqual(cp.records[0].source_evidence,c.source_evidence);
  assert.equal(cp.records[0].contact_authorized,false);
  assert.equal(fs.statSync(path.join(dir,'checkpoint.json')).mode&0o077,0);
  c.source_evidence.en='modified';
  const bad=await runDiscovery({sources,now});assert.equal(bad.sources[0].state,'held');assert.equal(bad.candidates.length,0);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('P0 difficult parts sourcing survives original CSV, not ordinary parts supply',()=>{
 const part=[...row];part[0]='Industrial equipment repair';part[1]='';part[2]='parts-001';part[9]='Contractor must source discontinued replacement parts for existing machines.';part[10]='';
 const ordinary=[...part];ordinary[2]='ordinary-001';ordinary[9]='Supply standard replacement parts from catalog.';
 const late=[...part];late[2]='late-001';late[9]='x'.repeat(3501)+' discontinued replacement parts';
 const r=normalizeCanada(csv(ordinary,late,part),{now});
 assert.equal(r.candidates.length,1);
 const x=r.candidates[0];assert.equal(x.suggested_lane,'parts-research');assert.equal(x.contact_authorized,false);
 assert.match(x.source_evidence.en,/discontinued replacement parts/);
 const plan=planBuyerResearch({schema:'evercraft.kaidance.discovery-checkpoint.v1',records:r.candidates},{now});
 assert.equal(plan.jobs.length,1);assert.equal(plan.jobs[0].offer_lane_hint,'research');assert.equal(plan.jobs[0].execution_authorized,false);
});

test('explicit collector revision refreshes legacy checkpoint once and reuses same revision within cadence',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ca-version-'));
 let calls=0;
 const sources=[{key:'ca',enabled:true,collect:async()=>{calls++;return normalizeCanada(csv(row),{now});}}];
 try{
  await checkpointCycle({directory:dir,sources,now});
  const revision='a'.repeat(40);
  const fresh=await checkpointCycle({directory:dir,sources,now:new Date(+now+1000),collectorRevision:revision});
  assert.equal(fresh.collector_revision,revision);assert.equal(calls,2);
  const replay=await checkpointCycle({directory:dir,sources,now:new Date(+now+2000),collectorRevision:revision});
  assert.equal(replay.reused_current_revision,true);assert.equal(calls,2);
  const changed=await checkpointCycle({directory:dir,sources,now:new Date(+now+3000),collectorRevision:'b'.repeat(40)});
  assert.equal(changed.collector_revision,'b'.repeat(40));assert.equal(calls,3);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'checkpoint.json'),'utf8')).cycles,3);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
