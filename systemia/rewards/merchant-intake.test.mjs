import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHeldMerchantIntake } from './merchant-intake.mjs';

const input={market_id:'yakima',location_id:'example-location',category:'Services',
  business_name:'Fictional Repair',public_website:'https://example.com/',
  consent_evidence_ref:'sha256:'+'a'.repeat(64)};
async function setup(t) {
  const stateDir=await mkdtemp(join(tmpdir(),'rewards-intake-'));
  t.after(()=>rm(stateDir,{recursive:true,force:true}));
  const options={stateDir,allowedMarkets:['yakima'],enabled:true};
  return {stateDir,options,intake:await createHeldMerchantIntake(options)};
}
test('intake is disabled unless explicitly configured',async()=>{
  await assert.rejects(createHeldMerchantIntake(),/intake_not_configured/);
});
test('held application persists privately, never verifies consent or activates merchant',async t=>{
  const {stateDir,intake,options}=await setup(t);
  const result=await intake.prepare(input);
  assert.equal(result.status,'held_for_operator_review');
  for(const k of ['consent_verified','identity_verified','participation_verified','publication_authorized','economic_write_authority','outreach_authorized']) assert.equal(result[k],false);
  const folder=join(stateDir,'rewards-merchant-review-v1');
  const files=await readdir(folder);assert.equal(files.length,1);
  const file=join(folder,files[0]);
  assert.equal((await stat(file)).mode&0o777,0o600);
  assert.equal(JSON.parse(await readFile(file,'utf8')).record.business_name,input.business_name);
  const reopened=await createHeldMerchantIntake(options);
  assert.equal((await reopened.prepare(input)).duplicate,true);
});
test('parallel retry creates exactly one record; conflicting location remains held',async t=>{
  const {intake}=await setup(t);
  const results=await Promise.all(Array.from({length:8},()=>intake.prepare(input)));
  assert.equal(results.filter(r=>!r.duplicate).length,1);
  await assert.rejects(intake.prepare({...input,business_name:'Changed business'}),/location_review_conflict/);
});
test('rejects unknown cities, missing references, unsafe URLs and extra authority or contact data',async t=>{
  const {intake}=await setup(t);
  for(const patch of [{market_id:'other'},{consent_evidence_ref:''},{public_website:'http://example.com'},
    {public_website:'https://user:pass@example.com'},{public_website:'https://example.com/?secret=x'},
    {public_website:'https://127.0.0.1'},{public_website:'https://foo.internal'},{points:100},
    {contact_email:'test@example.invalid'},{publication_authorized:true}]){
    await assert.rejects(intake.prepare({...input,...patch}));
  }
});
