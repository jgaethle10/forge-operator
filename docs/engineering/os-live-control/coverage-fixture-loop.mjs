// One integrated synthetic procedure transition: observe DOM, propose,
 // confirm, dispatch, read back, verify via existing continuity engine.
 // No native input, external applications, real records or authenticated grants.
import {fictionalRequest as request,createAgencyReviewSession,verifyAgencyOutcome} from './agency-workflow.mjs';
import {createProcedureContinuity} from './procedure-continuity.mjs';
import {createGroundedFixtureSession} from './semantic-action.mjs';
export function readCoverageFixture(root){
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
   if(!['vehicle_detail','coverage_editor'].includes(screen))return null;
   return {screen,revision:Number(rev),account:read('account'),policy:read('policy'),vehicle:read('vehicle'),
     effective_date:null,collision:bool('collision'),comprehensive:bool('comprehensive'),
     unrelated_coverage_unchanged:bool('unrelated')};
 }catch{return null;}
}
export function createCoverageFixtureLoop(root){
 const procedure=createProcedureContinuity({review:createAgencyReviewSession(),verifyOutcome:verifyAgencyOutcome});
 const grounding=createGroundedFixtureSession(root);
 let pending=null,dispatched=false,stopped=false;
 const flags={native_input_authorized:false,external_action_authorized:false,production_execution_verified:false};
 const result=(status,extra={})=>({status,...extra,...flags});
 return Object.freeze({
   propose(){
     if(stopped)return result('stopped');
     if(procedure.snapshot().status!=='ready')return result('held_procedure_not_ready');
     const before=readCoverageFixture(root);
     if(!before||before.screen!=='vehicle_detail')return result('held_observation');
     const grounded=grounding.propose();
     if(grounded.status!=='proposed')return result(grounded.status);
     const proposed=procedure.propose(request,before);
     if(proposed.status!=='proposed')return result(proposed.status,{reason:proposed.reason??null});
     if(proposed.proposal.kind!==grounded.ticket.kind){procedure.stop();grounding.stop();stopped=true;return result('held_intent_mismatch');}
     const ticket=Object.freeze({kind:proposed.proposal.kind,label:grounded.ticket.label,why:proposed.proposal.why,
       requires_explicit_confirmation:true});
     pending={ticket,procedure:proposed.proposal,grounding:grounded.ticket};
     return result('proposed',{ticket});
   },
   confirm(ticket,choice){
     if(stopped||!pending||pending.ticket!==ticket)return result('held_no_current_ticket');
     const p=pending;pending=null;
     const approval=procedure.confirm(p.procedure,request,readCoverageFixture(root),choice==='confirm_fixture_click'?'confirm':'reject');
     if(approval.status!=='awaiting_observed_outcome'){grounding.confirm(p.grounding,'reject');return result(approval.status);}
     const activation=grounding.confirm(p.grounding,choice);
     if(activation.status!=='fixture_click_dispatched'){
       // Do not infer success from a changed screen after a rejected dispatch.
       // This one-transition lab deliberately holds for human review.
       stopped=true;procedure.stop();grounding.stop();
       return result('held_dispatch_not_performed',{reason:activation.status});
     }
     dispatched=true;
     return result('fixture_click_dispatched',{outcome_verified:false});
   },
   inspect(){
     if(!dispatched)return result('held_no_dispatched_action');
     const observation=readCoverageFixture(root);
     const outcome=procedure.observe(observation);
     if(outcome.status==='fixture_outcome_verified')dispatched=false;
     return result(outcome.status,{verified_steps:procedure.snapshot().observed_steps.length});
   },
   stop(){stopped=true;pending=null;grounding.stop();procedure.stop();},
   snapshot(){return procedure.snapshot();}
 });
}
