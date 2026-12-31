// Existing Evercraft OS Live Control browser sandbox: wire the actual synthetic procedure engine.
// All state is fictional and local to this page. No carrier or desktop input.
import {fictionalRequest as request,createAgencyReviewSession,verifyAgencyOutcome,verifyAgencyResume,verifyAgencyReconciliation} from './agency-workflow.mjs';
import {createProcedureContinuity} from './procedure-continuity.mjs';
const el=id=>document.getElementById('agency-'+id);
const screens=['account_search','account_summary','policy_detail','vehicle_detail','coverage_editor','change_review'];
const makeView=(index,revision,patch={})=>({
 screen:screens[index],revision,account:index>=1?request.account:null,policy:index>=2?request.policy:null,
 vehicle:index>=3?request.vehicle:null,effective_date:index===5?request.effective_date:null,
 collision:index>=4?index!==5:null,comprehensive:index>=4?index!==5:null,
 unrelated_coverage_unchanged:index>=4?true:null,...patch
});
let session,view,proposal=null,status='not_started',fault=false;
const start=()=>{
 if(session?.snapshot().unresolved_step&&['awaiting_outcome','outcome_uncertain'].includes(session.snapshot().status))return;
 session?.stop();
 session=createProcedureContinuity({review:createAgencyReviewSession(),verifyOutcome:verifyAgencyOutcome,
 createReview:createAgencyReviewSession,verifyResume:verifyAgencyResume,verifyReconcile:verifyAgencyReconciliation});
 view=makeView(0,1);proposal=null;status='ready';fault=false;render();
};
function render(){
 const snapshot=session?.snapshot(),phase=snapshot?.status;
 el('screen').textContent=view?.screen??'not_started';
 el('identity').textContent=[view?.account,view?.policy,view?.vehicle].filter(Boolean).join(' / ')||'No record selected';
 el('status').textContent=status;
 el('why').textContent=proposal?.why??(status==='review_ready'?'Draft matches the fictional request. Nothing submitted.':'');
 el('count').textContent=String(snapshot?.observed_steps.length??0);
 el('start').disabled=['awaiting_outcome','outcome_uncertain'].includes(phase);
 el('propose').disabled=phase!=='ready'||status==='review_ready';
 el('confirm').disabled=phase!=='awaiting_confirmation'||!proposal;
 el('fault').disabled=el('confirm').disabled;
 el('stop').disabled=!session||snapshot.stop_requested;
 el('inspect').disabled=!['awaiting_outcome','outcome_uncertain'].includes(phase);
 el('human').disabled=phase!=='stopped';
 el('resume').disabled=phase!=='stopped';
 el('reconcile').disabled=phase!=='stopped';
}
el('start').onclick=start;
el('propose').onclick=()=>{const r=session.propose(request,view);proposal=r.proposal??null;status=r.status;render();};
function confirm(withFault){
 const r=session.confirm(proposal,request,view,'confirm');proposal=null;status=r.status;
 if(r.status==='awaiting_observed_outcome'){
   fault=withFault;
   if(!withFault)view=makeView(screens.indexOf(view.screen)+1,view.revision+1);
   status=session.observe(view).status;
 }
 render();
}
el('confirm').onclick=()=>confirm(false);
el('fault').onclick=()=>confirm(true);
el('inspect').onclick=()=>{
 // Fixture-only: simulate later observation of the correct next screen.
 if(fault){view=makeView(screens.indexOf(view.screen)+1,view.revision+1);fault=false;}
 status=session.observe(view).status;render();
};
el('stop').onclick=()=>{status=session.stop().status;proposal=null;render();};
el('human').onclick=()=>{
 // Human may advance a known screen, but this does not count as AI work.
 view=makeView(Math.min(screens.indexOf(view.screen)+1,5),view.revision+1);status='human_navigation';render();
};
el('resume').onclick=()=>{
 view={...view,revision:view.revision+1};status=session.resume(request,view,'resume').status;render();
};
el('reconcile').onclick=()=>{
 view={...view,revision:view.revision+1};status=session.reconcile(request,view,'replan_same_request').status;render();
};
window.addEventListener('keydown',e=>{if(e.key==='Escape'&&session&&!session.snapshot().stop_requested){status=session.stop().status;proposal=null;render();}});
window.addEventListener('pagehide',()=>session?.stop());
render();
