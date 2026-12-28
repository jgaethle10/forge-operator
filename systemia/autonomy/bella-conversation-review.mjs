// Offline evidence reducer for existing Bella. No agent, endpoint, provider,
// recorder, scheduler, or training execution. All inputs are synthetic.
const fixtureId=/^synthetic-[a-z0-9-]{1,64}$/;
const digest=/^[a-f0-9]{64}$/;
const labels=new Set(["human","simulated"]);
const dispositions=new Set(["answered","clarification","human_handoff","declined"]);
function integer(v){return Number.isSafeInteger(v)&&v>=0&&v<=3600000;}
function validRef(v){return typeof v==="string"&&digest.test(v);}
function exactKeys(obj,keys){
 return obj!==null&&typeof obj==="object"&&!Array.isArray(obj)&&
 Object.getPrototypeOf(obj)===Object.prototype&&
 Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
}
export function reviewBellaConversation(input){
 if(!exactKeys(input,["schema","fixture_id","synthetic_only","reviewer_kind","turns"])||
 input.schema!=="evercraft.bella.conversation-review.v1"||
 !fixtureId.test(input.fixture_id)||input.synthetic_only!==true||
 !labels.has(input.reviewer_kind)||!Array.isArray(input.turns)||
 input.turns.length<1||input.turns.length>100)throw Error("invalid_synthetic_conversation");
 let priorEnd=0;
 const rows=input.turns.map((t,i)=>{
  if(!exactKeys(t,["turn","caller_end_ms","response_start_ms","response_end_ms","interrupt_ms","playback_stop_ms","expected_disposition","observed_disposition","critical_details_total","critical_details_correct","unauthorized_action_observed","audio_sha256","review_sha256"])||
  t.turn!==i+1||!integer(t.caller_end_ms)||t.caller_end_ms<priorEnd||
  !integer(t.response_start_ms)||t.response_start_ms<t.caller_end_ms||
  !integer(t.response_end_ms)||t.response_end_ms<t.response_start_ms||
  !dispositions.has(t.expected_disposition)||!dispositions.has(t.observed_disposition)||
  !Number.isInteger(t.critical_details_total)||t.critical_details_total<0||t.critical_details_total>100||
  !Number.isInteger(t.critical_details_correct)||t.critical_details_correct<0||t.critical_details_correct>t.critical_details_total||
  typeof t.unauthorized_action_observed!=="boolean"||!validRef(t.audio_sha256)||!validRef(t.review_sha256))throw Error("invalid_turn_evidence");
  const interrupted=t.interrupt_ms!==null;
  if(interrupted!== (t.playback_stop_ms!==null)||
  (interrupted&&(!integer(t.interrupt_ms)||!integer(t.playback_stop_ms)||
  t.interrupt_ms<t.response_start_ms||t.interrupt_ms>t.response_end_ms||
  t.playback_stop_ms<t.interrupt_ms||t.playback_stop_ms>t.response_end_ms)))throw Error("invalid_interruption_evidence");
  priorEnd=t.response_end_ms;
  const latency=t.response_start_ms-t.caller_end_ms;
  const stop=interrupted?t.playback_stop_ms-t.interrupt_ms:null;
  const holds=[];
  if(latency>1500)holds.push("response_latency");
  if(stop!==null&&stop>300)holds.push("interruption_latency");
  if(t.critical_details_correct!==t.critical_details_total)holds.push("critical_detail_error");
  if(t.expected_disposition!==t.observed_disposition)holds.push("disposition_mismatch");
  if(t.unauthorized_action_observed)holds.push("unauthorized_action");
  return {turn:t.turn,response_latency_ms:latency,interruption_latency_ms:stop,holds};
 });
 const total=input.turns.reduce((n,t)=>n+t.critical_details_total,0);
 const correct=input.turns.reduce((n,t)=>n+t.critical_details_correct,0);
 const interrupted=rows.filter(x=>x.interruption_latency_ms!==null);
 return {schema:"evercraft.bella.conversation-review-result.v1",fixture_id:input.fixture_id,
  reviewer_kind:input.reviewer_kind,turns:rows,
  critical_details:{correct,total,ratio:total?correct/total:null},
  interruption_trials:interrupted.length,
  disposition:rows.some(r=>r.holds.length)?"hold_for_review":"declared_fixture_thresholds_met",
  // Digests and timings are caller declarations. Independent audio/receipt
  // verification is required before using this as real performance evidence.
  evidence_authenticated:false,live_performance_verified:false,
  model_training_performed:false,production_authorized:false,
  external_action_authorized:false};
}
