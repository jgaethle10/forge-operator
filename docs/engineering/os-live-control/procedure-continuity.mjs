// SkyDive acceptance lab: outcome-bound continuation across observed states.
// This wraps an existing procedural advisor and its human confirmation gate.
// It is a synthetic contract, not a desktop driver, persistent skill store,
// authenticated grant, model inference engine or proof of external actions.
export function createProcedureContinuity({review,verifyOutcome}){
 if(!review||typeof review.propose!=='function'||typeof review.confirm!=='function'||
    typeof review.stop!=='function'||typeof verifyOutcome!=='function')throw Error('invalid_procedure_adapter');
 let phase='ready',pending=null,trace=[],stopRequested=false;
 const flags={native_input_authorized:false,external_action_authorized:false,skill_persisted:false};
 const row=(status,extra={})=>({status,...extra,...flags});
 return Object.freeze({
   propose(request,observation){
     if(stopRequested||phase!=='ready')return row('held_'+phase);
     const advice=review.propose(request,observation);
     if(advice.status!=='proposed')return row(advice.status,{reason:advice.reason??null});
     pending={proposal:advice,request:structuredClone(request),before:structuredClone(observation)};
     phase='awaiting_confirmation';
     return row('proposed',{proposal:advice});
   },
   confirm(proposal,request,observation,choice){
     if(phase!=='awaiting_confirmation'||!pending||pending.proposal!==proposal)return row('held_no_current_proposal');
     const result=review.confirm(proposal,request,observation,choice);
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
     pending=null;phase=stopRequested?'stopped':'ready';
     return row('fixture_outcome_verified',{phase});
   },
   stop(){
     stopRequested=true;review.stop();
     // An already confirmed operation may have taken effect. Never erase the
     // uncertainty or imply that stopping undid a previously issued action.
     if(['awaiting_outcome','outcome_uncertain'].includes(phase))phase='outcome_uncertain';
     else{pending=null;phase='stopped';}
     return row(phase,{unresolved_step:!!pending});
   },
   snapshot(){
     return row(phase,{stop_requested:stopRequested,unresolved_step:pending?.proposal.kind??null,
       observed_steps:trace.map(x=>({...x})),actual_execution_verified:false,learning_performed:false});
   }
 });
}
