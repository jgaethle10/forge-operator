import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {runGravityHistoricalBenchmark} from '../organism/gravity-historical-benchmark.mjs';
import {gravityExtractiveReviewPrompt} from '../organism/gravity-draft-quality.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'gravity-benchmark-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 for(const name of ['radar','review','token'])fs.mkdirSync(path.join(root,name),{mode:0o700});
 const put=(name,obj)=>fs.writeFileSync(path.join(root,name),JSON.stringify(obj),{mode:0o600});
 const packet={packet_id:'research-'+hash('fictional'),publication_authority:false,excerpts:Array.from({length:8},(_,i)=>({excerpt_id:'excerpt-'+i,untrusted_text:'Fictional research evidence number '+i+' for this test fixture.'}))};
 const packetSha=hash(JSON.stringify(packet)),attempt='fixture-attempt',stem=hash(attempt),baseline='Unstructured baseline research prose.';
 const common={goal_key:'gravity-'+packet.packet_id,attempt_key:attempt,packet_sha256:packetSha,request_id:'gravity:'+stem,prompt_sha256:hash('old prompt')};
 put('review/'+stem+'.intent.json',{schema:'evercraft.gravity.local-review-intent.v1',...common});
 put('review/'+stem+'.draft.json',{schema:'evercraft.gravity.local-review-draft.v1',...common,model:'qwen2.5:1.5b',provider_receipt:'sha256:'+hash('old'),output_sha256:hash(baseline),untrusted_model_draft:baseline,independent_claim_verification:false,publication_authority:false});
 put('radar/editorial-research-packets.json',{packets:[packet]});
 const tokenFile=path.join(root,'token','gateway');fs.writeFileSync(tokenFile,'x'.repeat(40),{mode:0o600});
 const args={root,tokenFile,authorizeOne:true,expectedBaselineSha:hash(baseline)};
 const calls=[];
 const fetchImpl=async(url,options)=>{
  calls.push(url);
  if(url.endsWith('/health'))return Response.json({ok:true,service:'raven-inference-gateway',provider:'ollama',model:'qwen2.5:1.5b',loopback_only:true,local_only_constraint_supported:true,external_side_effects_authorized:false});
  assert.equal(url,'http://127.0.0.1:4322/v1/infer');
  const req=JSON.parse(options.body);
  assert.equal(req.input,gravityExtractiveReviewPrompt(packet));assert.equal(req.constraints.local_only,true);
  assert.ok(req.request_id.startsWith('gravity-benchmark:'));assert.equal(fs.readdirSync(path.join(root,'quality-benchmark')).length,1);
  return Response.json({status:'completed',provider:'ollama',model:'qwen2.5:1.5b',base44_used:false,external_side_effects_authorized:false,provider_receipt:'sha256:'+hash('new'),text:JSON.stringify({schema:'evercraft.gravity.extractive-review-draft.v1',rows:packet.excerpts.map(e=>({excerpt_id:e.excerpt_id,quote:e.untrusted_text,review_question:'What independent source supports this?'}))})});
 };
 return {args:{...args,fetchImpl},root,calls};
}
test('historical benchmark binds frozen evidence, persists before inference and prevents replay',async t=>{
 const {args,root,calls}=fixture(t);
 const result=await runGravityHistoricalBenchmark(args);
 assert.equal(result.quality.matched,8);assert.equal(result.quality.state,'LITERAL_REFERENCES_MATCH_REVIEW_REQUIRED');
 assert.equal(result.semantic_accuracy_measured,false);assert.equal(result.publication_authority,false);
 assert.equal(result.baseline_under_new_contract.reason,'unstructured_model_output');
 assert.equal(fs.readdirSync(path.join(root,'quality-benchmark')).length,2);
 await assert.rejects(runGravityHistoricalBenchmark(args),{code:'EEXIST'});
 assert.equal(calls.filter(x=>x.endsWith('/v1/infer')).length,1);
});
test('wrong digest or absent permit cannot call gateway',async t=>{
 const {args,calls}=fixture(t);
 await assert.rejects(runGravityHistoricalBenchmark({...args,authorizeOne:false}),/explicit_one_experiment/);
 await assert.rejects(runGravityHistoricalBenchmark({...args,expectedBaselineSha:hash('wrong')}),/historical_baseline_binding_invalid/);
 assert.equal(calls.length,0);
});
test('uncertain inference preserves intent and cannot replay',async t=>{
 const {args,root,calls}=fixture(t);
 const fetchImpl=async(url,opts)=>{if(url.endsWith('/infer'))throw Error('fixture timeout');return args.fetchImpl(url,opts);};
 await assert.rejects(runGravityHistoricalBenchmark({...args,fetchImpl}),/fixture timeout/);
 assert.equal(fs.readdirSync(path.join(root,'quality-benchmark')).length,1);
 await assert.rejects(runGravityHistoricalBenchmark(args),{code:'EEXIST'});
 assert.equal(calls.filter(x=>x.endsWith('/v1/infer')).length,0);
});
