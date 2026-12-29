import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {runForestCompanyPulse,validateForestHistory} from '../systemia/organism/kaidance-forest-growth-cycle.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
function fixture(t){
 const parent=fs.mkdtempSync(path.join(os.tmpdir(),'forest-recovery-'));
 t.after(()=>fs.rmSync(parent,{recursive:true,force:true}));
 const companyOutDir=path.join(parent,'kaidance-company-heartbeat'),forestOutDir=path.join(parent,'kaidance-forest-growth');
 for(const p of [companyOutDir,forestOutDir])fs.mkdirSync(p,{mode:0o700});
 const now=new Date('2026-12-24T19:00:00Z');
 return {companyOutDir,forestOutDir,now,companyTick:Math.floor(+now/300000),enabled:true};
}
test('disabled, CI, duplicate and wrong tick cannot call worker',async t=>{
 const f=fixture(t);const expand=()=>{throw Error('unexpected_worker')};
 for(const [over,status] of [[{enabled:false},'not_admitted'],[{githubActions:true},'owned_runtime_not_verified_in_ci'],[{companyDuplicate:true},'company_heartbeat_duplicate'],[{companyTick:0},'unverified_company_tick']]){
  const r=await runForestCompanyPulse({...f,...over,expand});assert.equal(r.status,status);assert.equal(r.new_counties,0);
 }
});
test('empty archive holds without downloading or writing',async t=>{
 const f=fixture(t);let calls=0;
 const r=await runForestCompanyPulse({...f,expand:()=>{calls++}});
 assert.equal(r.status,'existing_research_history_handoff_required');assert.equal(calls,0);assert.deepEqual(fs.readdirSync(f.forestOutDir),[]);
});
test('history verifies raw and parsed bytes, rejects tampering and substituted receipt',t=>{
 const {forestOutDir}=fixture(t);const area='53001',dir=path.join(forestOutDir,area);fs.mkdirSync(dir,{mode:0o700});
 const raw=Buffer.from('synthetic CSV'),parsed=Buffer.from(JSON.stringify({source_file_sha256:sha(raw),result:{area_fips:area,year:2025}}));
 const receipt=Buffer.from(JSON.stringify({schema:'evercraft.forest-005.county-receipt.v1',area,year:2025,publication_authorized:false,raw_sha256:sha(raw),baseline_sha256:sha(parsed)}));
 for(const [name,data] of [['source.csv',raw],['baseline.json',parsed],['receipt.json',receipt]])fs.writeFileSync(path.join(dir,name),data,{mode:0o600});
 assert.equal(validateForestHistory(forestOutDir,{[area]:sha(receipt)}),1);
 assert.throws(()=>validateForestHistory(forestOutDir),/history_receipt_hold/);
 fs.appendFileSync(path.join(dir,'source.csv'),'tamper');
 assert.throws(()=>validateForestHistory(forestOutDir,{[area]:sha(receipt)}),/history_digest_hold/);
});
test('unsafe alternate directory is rejected',async t=>{
 const f=fixture(t);fs.chmodSync(f.forestOutDir,0o755);
 const r=await runForestCompanyPulse(f);assert.equal(r.status,'private_output_not_admitted');
});
