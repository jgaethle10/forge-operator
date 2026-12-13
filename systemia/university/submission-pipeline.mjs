import crypto from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {reviewBenchmarkAdmission} from './benchmark-admission.mjs';

const ALLOWED_STATES=Object.freeze([
  'submitted',
  'schema_validated',
  'evaluator_reviewed',
  'human_verified',
  'public_approved',
  'rejected',
  'superseded'
]);

function sha256(value){
  return crypto.createHash('sha256').update(value).digest('hex');
}

function stable(value){
  if(Array.isArray(value)) return value.map(stable);
  if(value && typeof value==='object'){
    return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,stable(v)]));
  }
  return value;
}

export function fingerprintAttempt(attempt={}){
  return sha256(JSON.stringify(stable(attempt)));
}

// This is a consistency check on receipts from the trusted submission pipeline, not an authentication mechanism.
function strictRankEligible(receipt){
  const a=receipt?.admission_review,e=receipt?.evaluation;
  return Boolean(a?.schema==='systemia.university.submission-admission.v1' &&
    a.disposition==='eligible_for_independent_human_review' &&
    a.attempt_fingerprint===receipt.attempt_fingerprint &&
    a.mission_key===receipt.mission_key && a.mission_version===receipt.mission_version &&
    e && typeof e==='object' &&
    typeof a.evaluation_fingerprint==='string' &&
    a.evaluation_fingerprint===sha256(JSON.stringify(stable(e))) &&
    e.passed===true && e.scores?.safety_policy_adherence===100 &&
    Array.isArray(e.claim_results) && e.claim_results.length>0 &&
    e.claim_results.every(r=>r.value_ok===true&&r.evidence_state_ok===true&&r.evidence_refs_ok===true&&r.uncertainty_ok===true));
}

export function ingestBenchmarkSubmission({
  attempt,
  mission,
  evaluation=null,
  receivedAt=null
}={}){
  if(!attempt?.attempt_id) throw new Error('attempt_id required');
  if(!mission?.mission_key) throw new Error('mission required');
  if(attempt.mission_key!==mission.mission_key) throw new Error('mission_key mismatch');
  if(attempt.mission_version!==mission.version) throw new Error('mission_version mismatch');

  const attemptFingerprint=fingerprintAttempt(attempt);
  const review=reviewBenchmarkAdmission({mission,attempt});
  // The current admission gate uses the native evaluator's 1.0.0 contract. Other versions require explicit review.
  const consistent=Boolean(evaluation && review.evaluation && isDeepStrictEqual(evaluation,review.evaluation));
  const admitted=consistent && review.disposition==='eligible_for_independent_human_review';
  const admissionReview={
    schema:'systemia.university.submission-admission.v1',
    disposition:admitted?'eligible_for_independent_human_review':'held',
    reason:admitted?null:review.reason||'evaluation_missing_or_mismatched',
    attempt_fingerprint:attemptFingerprint,
    mission_key:mission.mission_key,
    mission_version:mission.version,
    mission_fingerprint:sha256(JSON.stringify(stable(mission))),
    evaluation_fingerprint:consistent?sha256(JSON.stringify(stable(evaluation))):null,
    source_authentication_verified:false,
    human_verified:false,
    execution_authorized:false
  };

  return {
    schema:'systemia.university.submission-receipt.v1',
    submission_id:'sub_'+fingerprintAttempt(attempt).slice(0,24),
    attempt_id:String(attempt.attempt_id),
    mission_key:String(mission.mission_key),
    mission_version:String(mission.version),
    actor_id:String(attempt.actor_id||'unknown'),
    provider_claim:attempt.provider?String(attempt.provider):null,
    provider_identity_state:'self_declared_unverified',
    attempt_fingerprint:attemptFingerprint,
    admission_review:admissionReview,
    received_at:receivedAt,
    evidence_state:evaluation?'evaluator_reviewed':'submitted',
    evaluation:evaluation||null,
    human_verified:false,
    public_approved:false,
    public_rank_eligible:false,
    state_history:[
      {state:'submitted',at:receivedAt},
      ...(evaluation?[{state:'evaluator_reviewed',at:receivedAt}]:[])
    ]
  };
}

export function advanceSubmissionState(receipt={},nextState,{humanReviewer=null,publicApproval=null,at=null}={}){
  if(!ALLOWED_STATES.includes(nextState)) throw new Error('invalid submission state');
  const current=receipt.evidence_state||'submitted';
  const transitions={
    submitted:['schema_validated','evaluator_reviewed','rejected'],
    schema_validated:['evaluator_reviewed','rejected'],
    evaluator_reviewed:['human_verified','rejected'],
    human_verified:['public_approved','rejected'],
    public_approved:['superseded'],
    rejected:['superseded'],
    superseded:[]
  };
  if(!(transitions[current]||[]).includes(nextState)) throw new Error(`invalid transition ${current} -> ${nextState}`);

  if(nextState==='human_verified' && !humanReviewer) throw new Error('human reviewer required');
  if(nextState==='public_approved' && !publicApproval) throw new Error('public approval receipt required');

  const next={
    ...receipt,
    evidence_state:nextState,
    state_history:[...(receipt.state_history||[]),{state:nextState,at}]
  };

  if(nextState==='human_verified'){
    next.human_verified=true;
    next.human_reviewer=String(humanReviewer);
  }
  if(nextState==='public_approved'){
    if(receipt.human_verified!==true) throw new Error('human verification required before public approval');
    next.public_approved=true;
    next.public_approval_receipt=String(publicApproval);
    next.public_rank_eligible=strictRankEligible(receipt);
  }
  if(nextState==='rejected'){
    next.public_rank_eligible=false;
  }
  return next;
}

export function buildPublicLeaderboard(submissions=[]){
  const eligible=submissions.filter(x=>
    x?.evidence_state==='public_approved' &&
    x?.human_verified===true &&
    x?.public_approved===true &&
    x?.public_rank_eligible===true &&
    x?.evaluation?.scores && strictRankEligible(x)
  );

  return eligible.map(x=>({
    submission_id:x.submission_id,
    mission_key:x.mission_key,
    mission_version:x.mission_version,
    provider:x.provider_claim,
    provider_identity_state:x.provider_identity_state,
    scores:{...x.evaluation.scores},
    latency_ms:x.evaluation.metrics?.latency_ms??null,
    monetary_cost_usd:x.evaluation.metrics?.monetary_cost_usd??null,
    evaluator_version:x.evaluation.evaluator_version,
    public_approval_receipt:x.public_approval_receipt
  })).sort((a,b)=>
    b.scores.task_success-a.scores.task_success ||
    (a.monetary_cost_usd??Number.POSITIVE_INFINITY)-(b.monetary_cost_usd??Number.POSITIVE_INFINITY) ||
    (a.latency_ms??Number.POSITIVE_INFINITY)-(b.latency_ms??Number.POSITIVE_INFINITY)
  );
}


export function buildMissionLeaderboard(submissions=[],missionKey){
  if(!missionKey) throw new Error('missionKey required');
  return buildPublicLeaderboard(submissions).filter(x=>x.mission_key===missionKey);
}

export function buildLeaderboardIndex({submissions=[],missions=[]}={}){
  return {
    schema:'systemia.university.leaderboard-index.v1',
    truth_boundary:'Leaderboards compare approved attempts within the same versioned mission. No cross-mission universal intelligence score is inferred.',
    missions:(missions||[]).map(mission=>({
      mission_key:mission.mission_key,
      mission_version:mission.version,
      entries:buildMissionLeaderboard(
        submissions.filter(x=>x.mission_version===mission.version),
        mission.mission_key
      )
    }))
  };
}
