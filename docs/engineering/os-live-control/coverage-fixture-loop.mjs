// Integrated synthetic procedure workflow: observe DOM, propose,
 // confirm, dispatch, read back, verify via existing continuity engine.
 // No native input, external applications, real records or authenticated grants.
import {fictionalRequest as request,adviseAgencyStep,adviseGranularAgencyStep,createAgencyReviewSession,verifyAgencyOutcome,verifyGranularAgencyOutcome} from './agency-workflow.mjs';
import {createProcedureContinuity} from './procedure-continuity.mjs';
import {createGroundedFixtureSession} from './semantic-action.mjs';
export function readCoverageFixture(root,{granular=false}={}){
 if(!root||root.id!=='live-control-grounding-fixture'||!root.isConnected)return null;
 const read=key=>{
   const nodes=root.querySelectorAll('[data-observation="'+key+'"]');
   if(nodes.length!==1)throw Error('observation_missing_or_ambiguous');
   return nodes[0].textContent.trim();
 };
 const bool=key=>{const v=read(key);if(v==='true')return true;if(v==='false')return false;if(v==='unknown')return null;throw Error('invalid_boolean');};
 try{
   const rev=read('revision');
   if(!/^\d{1,10}$/.test(rev))return null;
   const screen=read('screen');
   if(!['account_search','account_summary','policy_detail','vehicle_detail','coverage_editor','change_review'].includes(screen))return null;
   const nullable=key=>{const v=read(key);return v==='unknown'?null:v;};
   const dateFields=root.querySelectorAll('[data-observation="effective_date"]');
   if(dateFields.length>1||screen==='change_review'&&dateFields.length!==1)return null;
   const view={screen,revision:Number(rev),account:nullable('account'),policy:nullable('policy'),vehicle:nullable('vehicle'),
     effective_date:dateFields.length?nullable('effective_date'):null,collision:bool('collision'),comprehensive:bool('comprehensive'),
     unrelated_coverage_unchanged:bool('unrelated')};
   if(granular&&screen==='coverage_editor'){
     for(const field of ['collision','comprehensive','effective_date']){
       const nodes=root.querySelectorAll('input[data-fixture-field="'+field+'"]');
       const type=field==='effective_date'?'date':'checkbox';
       if(nodes.length!==1||nodes[0].type!==type)return null;
       view[field]=type==='date'?nodes[0].value||null:nodes[0].checked;
     }
   }
   return view;
 }catch{return null;}
}
export function createCoverageFixtureLoop(root,{granular=false}={}){
 const advisor=granular?adviseGranularAgencyStep:adviseAgencyStep;
 const read=()=>readCoverageFixture(root,{granular});
 const procedure=createProcedureContinuity({review:createAgencyReviewSession({granular}),verifyOutcome:granular?verifyGranularAgencyOutcome:verifyAgencyOutcome});
 const grounding=createGroundedFixtureSession(root);
 let pending=null,dispatched=false,stopped=false;
 const flags={native_input_authorized:false,external_action_authorized:false,production_execution_verified:false};
 const result=(status,extra={})=>({status,...extra,...flags});
 return Object.freeze({
   propose(){
     if(stopped)return result('stopped');
     if(procedure.snapshot().status!=='ready')return result('held_procedure_not_ready');
     const before=read();
     if(!before)return result('held_observation');
     const advice=advisor(request,before);
     if(advice.status==='review_ready'){
       // Respect the continuity checkpoint even at the terminal review screen.
       const end=procedure.propose(request,before);
       return result(end.status,{reason:end.reason??null,verified_steps:procedure.snapshot().observed_steps.length});
     }
     if(advice.status!=='proposed')return result(advice.status,{reason:advice.reason??null});
     const grounded=grounding.propose(advice.kind);
     if(grounded.status!=='proposed')return result(grounded.status);
     if(grounded.ticket.field_type&&grounded.ticket.current_value!==(before[advice.target]??''))return result('held_field_observation_mismatch');
     const proposed=procedure.propose(request,before);
     if(proposed.status!=='proposed')return result(proposed.status,{reason:proposed.reason??null});
     if(proposed.proposal.kind!==grounded.ticket.kind){procedure.stop();grounding.stop();stopped=true;return result('held_intent_mismatch');}
     const ticket=Object.freeze({kind:proposed.proposal.kind,label:grounded.ticket.label,why:proposed.proposal.why,
       ...(grounded.ticket.field_type?{current_value:grounded.ticket.current_value,desired_value:grounded.ticket.desired_value}:{}),requires_explicit_confirmation:true});
     pending={ticket,procedure:proposed.proposal,grounding:grounded.ticket};
     return result('proposed',{ticket});
   },
   confirm(ticket,choice){
     if(stopped||!pending||pending.ticket!==ticket)return result('held_no_current_ticket');
     const p=pending;pending=null;
     const approval=procedure.confirm(p.procedure,request,read(),choice==='confirm_fixture_click'?'confirm':'reject');
     if(approval.status!=='awaiting_observed_outcome'){grounding.confirm(p.grounding,'reject');return result(approval.status);}
     const activation=grounding.confirm(p.grounding,choice);
     if(!['fixture_click_dispatched','fixture_field_edit_dispatched'].includes(activation.status)){
       // Do not infer success from a changed screen after a rejected dispatch.
       // This fixture lab deliberately holds for human review.
       stopped=true;procedure.stop();grounding.stop();
       return result('held_dispatch_not_performed',{reason:activation.status});
     }
     dispatched=true;
     return result(activation.status,{outcome_verified:false});
   },
   inspect(){
     if(!dispatched)return result('held_no_dispatched_action');
     const observation=read();
     const outcome=procedure.observe(observation);
     if(outcome.status==='fixture_outcome_verified')dispatched=false;
     return result(outcome.status,{verified_steps:procedure.snapshot().observed_steps.length});
   },
   stop(){stopped=true;pending=null;grounding.stop();procedure.stop();},
   snapshot(){return procedure.snapshot();}
 });
}
