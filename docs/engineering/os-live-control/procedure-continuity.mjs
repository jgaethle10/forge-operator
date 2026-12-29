// SkyDive acceptance lab: outcome-bound continuation across observed states.
// This wraps an existing procedural advisor and its human confirmation gate.
// It is a synthetic contract, not a desktop driver, persistent skill store,
// authenticated grant, model inference engine or proof of external actions.
export function createProcedureContinuity({review,verifyOutcome,createReview,verifyResume}){
 if(!review||typeof review.propose!=='function'||typeof review.confirm!=='function'||
    typeof review.stop!=='function'||typeof verifyOutcome!=='function')throw Error('invalid_procedure_adapter');
 let phase='ready',pending=null,trace=[],stopRequested=false,activeReview=review,checkpoint=null;
 const flags={native_input_authorized:false,external_action_authorized:false,skill_persisted:false};
 const row=(status,extra={})=>({status,...extra,...flags});
 return Object.freeze({
   propose(request,observation){
     if(stopRequested||phase!=='ready')return row('held_'+phase);
     const advice=activeReview.propose(request,observation);
     if(advice.status!=='proposed')return row(advice.status,{reason:advice.reason??null});
     pending={proposal:advice,request:structuredClone(request),before:structuredClone(observation)};
     phase='awaiting_confirmation';
     return row('proposed',{proposal:advice});
   },
   confirm(proposal,request,observation,choice){
     if(phase!=='awaiting_confirmation'||!pending||pending.proposal!==proposal)return row('held_no_current_proposal');
     const result=activeReview.confirm(proposal,request,observation,choice);
     if(result.status!=='confirmed_for_synthetic_rehearsal'){
       pending=null;phase='ready';return row(result.status);
     }
     phase='awaiting_outcome';
     return row('awaiting_observed_outcome',{kind:proposal.kind});
   },
   observe(observation){
     if(!pending||!['awaiting_outcome','outcome_uncertain'].includes(phase))return row('held_no_unresolved_step');
     let verified=false;
     try{verified=verifyOutcome(pending.request,pending.before,pending.proposal,observation)===true;}catch{}
     if(!verified){
       phase='outcome_uncertain';
       return row('held_outcome_uncertain',{next:'reinspect_before_retry',kind:pending.proposal.kind});
     }
     trace.push(Object.freeze({kind:pending.proposal.kind,before_revision:pending.before.revision,
       after_revision:observation.revision,outcome:'matches_fixture_postcondition'}));
     checkpoint={request:structuredClone(pending.request),observation:structuredClone(observation)};
     pending=null;phase=stopRequested?'stopped':'ready';
     return row('fixture_outcome_verified',{phase});
   },
   stop(){
     stopRequested=true;activeReview.stop();
     // An already confirmed operation may have taken effect. Never erase the
     // uncertainty or imply that stopping undid a previously issued action.
     if(['awaiting_outcome','outcome_uncertain'].includes(phase))phase='outcome_uncertain';
     else{pending=null;phase='stopped';}
     return row(phase,{unresolved_step:!!pending});
   },
   // Resume is a new review session, not restoration of a revoked ticket.
   // The previous confirmed outcome is a checkpoint, never an execution grant.
   resume(request,observation,choice){
     if(phase!=='stopped'||pending)return row('held_unresolved_or_not_stopped');
     if(choice!=='resume')return row('held_operator_did_not_resume');
     if(!checkpoint||typeof createReview!=='function'||typeof verifyResume!=='function')
       return row('held_no_verified_checkpoint');
     let matched=false;
     try{matched=verifyResume(structuredClone(checkpoint.request),structuredClone(checkpoint.observation),request,observation)===true;}catch{}
     if(!matched)return row('held_checkpoint_changed',{next:'human_reconcile_current_state'});
     let next;
     try{next=createReview();}catch{return row('held_review_adapter_unavailable');}
     if(!next||next===activeReview||typeof next.propose!=='function'||typeof next.confirm!=='function'||typeof next.stop!=='function')
       return row('held_review_adapter_unavailable');
     activeReview=next;stopRequested=false;phase='ready';
     checkpoint={request:structuredClone(request),observation:structuredClone(observation)};
     return row('resumed_for_synthetic_review',{fresh_confirmation_required:true,completed_steps:trace.length});
   },
   snapshot(){
     return row(phase,{stop_requested:stopRequested,unresolved_step:pending?.proposal.kind??null,
       resume_checkpoint_available:phase==='stopped'&&!!checkpoint&&!pending,
       observed_steps:trace.map(x=>({...x})),actual_execution_verified:false,learning_performed:false});
   }
 });
}
