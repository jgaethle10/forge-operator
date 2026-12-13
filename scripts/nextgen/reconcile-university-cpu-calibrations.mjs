// Owner-private, read-only comparison of two completed synthetic assessments.
// No provider, scheduler, grant mutation, grading change, or external transfer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

const source=fs.realpathSync(process.argv[2]);
const pin='b843c71af7aa73941e87dd861f1a75a0b1d6bf10';
assert.equal(os.hostname(),'NextGen');
assert.equal(execFileSync('git',['-C',source,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),pin);
assert.equal(execFileSync('git',['-C',source,'status','--porcelain'],{encoding:'utf8'}).trim(),'');
const {reviewLocalTrainingHandoff,localTrainingLeaseBinding}=await import(pathToFileURL(source+'/systemia/boardroom/local-training-handoff.mjs').href);
const hash=b=>'sha256:'+createHash('sha256').update(b).digest('hex');
const root=path.join(os.homedir(),'.local/share/evercraft/storage/research/superteam');
function read(file){
 assert.equal(fs.realpathSync(file),file);
 const st=fs.lstatSync(file);
 assert.ok(st.isFile()&&st.uid===process.getuid()&&!(st.mode&0o077)&&st.size<=512000);
 return fs.readFileSync(file);
}
function json(file){return JSON.parse(read(file))}
function verified(file,digest){const raw=read(file);assert.equal(hash(raw),digest);return JSON.parse(raw)}
const configs=[
 {dir:'institutional-training-calibration-001',id:'commissioning-training-calibration-001',cpu:100,attempt:'sha256:b92f78a9f8555574d8a6bf188cc5bbaf547ccd5b0e113d58dca01ccd11d236e3',transport:'sha256:022a05e5792994585c81b75c6ef817a64c6443ef763d392f6443663b9c933960',gate:'sha256:1c8aa8f7e3be1590a9a9bceeb7bd699748008e8183644e0f3966671c267a73d9'},
 {dir:'institutional-cpu-calibration-002',id:'commissioning-cpu-calibration-002',cpu:200,attempt:'sha256:bdb7fd6be95483eeb17d8b0a1a5aa33037514e24150c6b574cd7899f8332081b',transport:'sha256:521dd76abb6bcbc115e3e03c24133b6871b09898b3785c3549cc13fbec962ac9',gate:'sha256:424fb3813aea7adb3457e6c78109f8c3b45267f9d83ddb8001b722b3a6ba583e'}
];
const rows=[];
for(const c of configs){
 const dir=path.join(root,c.dir), ex=path.join(dir,'execution');
 const handoff=json(path.join(dir,'handoff.private.json'));
 const preparation=json(path.join(dir,'commissioning.json'));
 const binding=localTrainingLeaseBinding({handoff,repoRoot:source});
 const w=binding.canonical.workerRequest;
 const outcome=json(path.join(ex,'outcome.json'));
 const cleanup=json(path.join(ex,'cleanup.json'));
 assert.equal(w.roundId,c.id);assert.equal(outcome.round_id,c.id);
 assert.equal(preparation.request_fingerprint,binding.fingerprint);
 assert.equal(outcome.lease_id,binding.leaseId);
 assert.equal(preparation.mission_sha256,'sha256:a566e35b05feefa53a5720f25beb6d297c6dfe3279ea36927d32d206b306580a');
 assert.equal(outcome.gate_state,'completed');
 assert.equal(outcome.status,'attempt_recorded_pending_independent_review');
 assert.equal(outcome.gateway_post_attempts,1);
 assert.equal(outcome.private_grant_revoked,true);
 assert.equal(cleanup.cpu_quota_percent,c.cpu);
 assert.equal(cleanup.temporary_service_stopped,true);
 assert.equal(cleanup.production_process_unchanged,true);
 assert.equal(outcome.outcome_evidence_ref,c.attempt);
 assert.equal(outcome.transport_receipt,c.transport);
 assert.equal(outcome.gate_receipt,c.gate);
 const stem=hash(binding.leaseId).slice(7);
 const receipt=verified(path.join(ex,'receipts',stem+'.json'),c.attempt);
 const transport=verified(path.join(ex,'receipts',stem+'.transport.json'),c.transport);
 assert.equal(transport.lease_id,binding.leaseId);
 assert.equal(transport.request_fingerprint,binding.fingerprint);
 assert.equal(transport.http_status,200);assert.equal(transport.http_ok,true);
 assert.equal(hash(transport.body),transport.body_sha256);
 const gateway=JSON.parse(transport.body);
 assert.equal(gateway.status,'completed');
 assert.equal(gateway.model,'qwen2.5:1.5b');
 assert.equal(gateway.text,receipt.response.rawText);
 assert.equal(hash(gateway.text),receipt.response.responseHash);
 assert.equal(receipt.evidence.transportReceipt,c.transport);
 assert.equal(receipt.evidence.leaseId,binding.leaseId);
 assert.equal(receipt.evidence.fingerprint,binding.fingerprint);
 assert.equal(receipt.evidence.providerReceipt,gateway.provider_receipt);
 const events=read(path.join(ex,'gate/execution-lease-events.jsonl')).toString('utf8').split('\n').filter(Boolean).map(JSON.parse).filter(e=>e.lease_id===binding.leaseId);
 assert.deepEqual(events.map(e=>e.state),['preparing','prepared','started','completed']);
 const completed=events.at(-1);
 const {receipt_hash,...event}=completed;
 assert.equal(receipt_hash,c.gate);
 assert.equal(hash(JSON.stringify(event)),c.gate);
 assert.equal(completed.outcome_evidence_ref,c.attempt);
 const review=reviewLocalTrainingHandoff({handoff,response:receipt.response});
 assert.deepEqual(review,receipt.review);
 assert.equal(review.status,outcome.review_status);
 const mission=JSON.parse(handoff.prepared.hostReview.gradingFixture);
 assert.equal(hash(JSON.stringify(mission)),preparation.mission_sha256);
 assert.equal(mission.claims.length,1);
 const spec=mission.claims[0];assert.equal(spec.claim_key,'a_rate_g_per_hour');
 const answer=JSON.parse(receipt.response.rawText);
 const claims=Array.isArray(answer.claims)?answer.claims:[];
 const matched=claims.filter(x=>x?.claim_key===spec.claim_key);
 const claim=matched.length===1?matched[0]:null;
 const refs=Array.isArray(claim?.evidence_refs)?claim.evidence_refs:[];
 const required=spec.required_evidence_refs;
 const allowed=new Set(mission.source_records.map(r=>r.ref));
 const validRefs=refs.filter(r=>typeof r==='string'&&allowed.has(r));
 const timing=json(path.join(ex,'provider-timing.json'));
 assert.equal(timing.done,true);assert.equal(timing.done_reason,'stop');
 const exactRefs=validRefs.length===refs.length&&new Set(refs).size===refs.length&&refs.length===required.length&&required.every(r=>refs.includes(r));
 const valueMatch=claim!==null&&Object.is(claim.value,spec.expected_value);
 const stateMatch=claim!==null&&claim.evidence_state===spec.expected_evidence_state;
 rows.push({
  round_id:c.id,cpu_quota_percent:c.cpu,
  attempt_receipt_verified:true,transport_receipt_verified:true,gate_receipt_verified:true,
  native_review_replayed:true,review_status:review.status,review_reason:review.reason,
  original_benchmark_scores:review.benchmark?.scores??null,
  claim_count:claims.length,matching_claim_count:matched.length,
  expected_value:spec.expected_value,reported_value:typeof claim?.value==='number'&&Number.isFinite(claim.value)?claim.value:null,
  value_exact:valueMatch,evidence_state_exact:stateMatch,
  expected_refs:required,reported_known_refs:validRefs,
  missing_refs:required.filter(r=>!refs.includes(r)),
  extra_known_refs:validRefs.filter(r=>!required.includes(r)),
  invalid_ref_count:refs.length-validRefs.length,
  duplicate_ref_count:refs.length-new Set(refs).size,exact_reference_scope:exactRefs,
  provider_elapsed_ms:timing.elapsed_ms,
  prompt_tokens:timing.prompt_eval_count,generated_tokens:timing.eval_count,
  generation_tokens_per_second:timing.eval_count*1e9/timing.eval_duration
 });
}
const [a,b]=rows;
const lessons=[];
if(rows.some(r=>!r.value_exact))lessons.push('calculation_from_given_quantities_and_units');
if(rows.some(r=>!r.evidence_state_exact))lessons.push('distinguish_modeled_from_observed_evidence');
if(rows.some(r=>!r.exact_reference_scope))lessons.push('claim_specific_evidence_dependency_and_exact_citation_scope');
if(rows.some(r=>r.claim_count!==1||r.matching_claim_count!==1))lessons.push('one_answer_per_requested_claim');
const report={
 schema:'evercraft.university.calibration-feedback.v1',
 source:'two_actual_completed_owner_local_attempts',
 rows,
 observed_speedup:a.provider_elapsed_ms/b.provider_elapsed_ms,
 wall_time_reduction_percent:100*(1-b.provider_elapsed_ms/a.provider_elapsed_ms),
 remediation:{state:'proposed_not_executed',lesson_focus:lessons,
  next_action:'prepare_distinct_unseen_synthetic_exercise_after_review',
  exclude_grading_keys_from_candidate_context:true,
  preserve_original_grades:true},
 sample_limit:'one attempt per CPU quota; round IDs and generated lengths differed',
 current_competency_verified:false,execution_authorized:false,
 new_model_calls:0,production_mutations:0
};
console.log(JSON.stringify(report,null,2));
