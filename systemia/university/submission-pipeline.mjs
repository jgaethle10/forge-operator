import crypto from 'node:crypto';
import { BENCHMARK_EVALUATOR_VERSION } from './benchmark-engine.mjs';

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

// Content binding, not authentication: a trusted reviewer and authorized store
// are still required. Historical unbound receipts are retained but not ranked.
function evaluationBinding(receipt){
  const evaluation=receipt?.evaluation;
  if(!evaluation || evaluation.schema!=='systemia.university.benchmark-evaluation.v1' ||
     evaluation.mission_key!==receipt.mission_key ||
     evaluation.mission_version!==receipt.mission_version ||
     evaluation.attempt_id!==receipt.attempt_id ||
     evaluation.actor_id!==receipt.actor_id ||
     (evaluation.provider??null)!==receipt.provider_claim ||
     typeof evaluation.evaluator_version!=='string' || !evaluation.evaluator_version.trim() ||
     typeof evaluation.passed!=='boolean' ||
     typeof receipt.attempt_fingerprint!=='string' ||
     !/^[a-f0-9]{64}$/.test(receipt.attempt_fingerprint) ||
     receipt.submission_id!=='sub_'+receipt.attempt_fingerprint.slice(0,24)) return null;
  return sha256(JSON.stringify(stable({
    schema:'systemia.university.evaluation-binding.v1',
    attempt_fingerprint:receipt.attempt_fingerprint,
    evaluation
  })));
}

function boundEvaluation(receipt){
  const digest=evaluationBinding(receipt);
  return digest!==null && receipt.evaluation_id==='eval_'+digest &&
    receipt.evaluation_fingerprint===digest;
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

  const receipt={
    schema:'systemia.university.submission-receipt.v1',
    submission_id:'sub_'+fingerprintAttempt(attempt).slice(0,24),
    attempt_id:String(attempt.attempt_id),
    mission_key:String(mission.mission_key),
    mission_version:String(mission.version),
    actor_id:String(attempt.actor_id||'unknown'),
    provider_claim:attempt.provider?String(attempt.provider):null,
    provider_identity_state:'self_declared_unverified',
    attempt_fingerprint:fingerprintAttempt(attempt),
    received_at:receivedAt,
    evidence_state:evaluation?'evaluator_reviewed':'submitted',
    evaluation:evaluation?structuredClone(evaluation):null,
    human_verified:false,
    public_approved:false,
    public_rank_eligible:false,
    state_history:[
      {state:'submitted',at:receivedAt},
      ...(evaluation?[{state:'evaluator_reviewed',at:receivedAt}]:[])
    ]
  };
  const digest=evaluationBinding(receipt);
  if(evaluation && !digest) throw new Error('evaluation_identity_mismatch');
  receipt.evaluation_fingerprint=digest;
  receipt.evaluation_id=digest?'eval_'+digest:null;
  return receipt;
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
  if(['human_verified','public_approved'].includes(nextState) && !boundEvaluation(receipt))
    throw new Error('evaluation_binding_required');
  if(nextState==='public_approved' && receipt.human_review_evaluation_id!==receipt.evaluation_id)
    throw new Error('evaluation_review_mismatch');
  if(nextState==='public_approved' && !publicApproval) throw new Error('public approval receipt required');

  const next={
    ...receipt,
    evidence_state:nextState,
    state_history:[...(receipt.state_history||[]),{state:nextState,at}]
  };

  if(nextState==='human_verified'){
    next.human_verified=true;
    next.human_reviewer=String(humanReviewer);
    next.human_review_evaluation_id=receipt.evaluation_id;
  }
  if(nextState==='public_approved'){
    if(receipt.human_verified!==true) throw new Error('human verification required before public approval');
    next.public_approved=true;
    next.public_approval_receipt=String(publicApproval);
    next.public_approval_evaluation_id=receipt.evaluation_id;
    next.public_rank_eligible=Boolean(receipt.evaluation?.passed);
  }
  if(nextState==='rejected'){
    next.public_rank_eligible=false;
  }
  return next;
}

export function buildPublicLeaderboard(submissions=[],{evaluatorVersion=BENCHMARK_EVALUATOR_VERSION}={}){
  const eligible=submissions.filter(x=>
    x?.evidence_state==='public_approved' &&
    x?.human_verified===true &&
    x?.public_approved===true &&
    x?.public_rank_eligible===true &&
    boundEvaluation(x) &&
    x.human_review_evaluation_id===x.evaluation_id &&
    x.public_approval_evaluation_id===x.evaluation_id &&
    x?.evaluation?.passed===true &&
    x?.evaluation?.evaluator_version===evaluatorVersion &&
    x?.evaluation?.scores
  );

  return eligible.map(x=>({
    submission_id:x.submission_id,
    evaluation_id:x.evaluation_id,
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


export function buildMissionLeaderboard(submissions=[],missionKey,options={}){
  if(!missionKey) throw new Error('missionKey required');
  return buildPublicLeaderboard(submissions,options).filter(x=>x.mission_key===missionKey);
}

export function buildLeaderboardIndex({submissions=[],missions=[]}={}){
  return {
    schema:'systemia.university.leaderboard-index.v1',
    truth_boundary:'Leaderboards compare approved attempts within the same mission and evaluator versions. No cross-mission universal intelligence score is inferred.',
    missions:(missions||[]).map(mission=>({
      mission_key:mission.mission_key,
      mission_version:mission.version,
      evaluator_version:mission.evaluator_version??BENCHMARK_EVALUATOR_VERSION,
      entries:buildMissionLeaderboard(
        submissions.filter(x=>x.mission_version===mission.version),
        mission.mission_key,
        {evaluatorVersion:mission.evaluator_version??BENCHMARK_EVALUATOR_VERSION}
      )
    }))
  };
}
