// Synthetic agency task knowledge for the existing Evercraft OS Live Control acceptance lab.
// Fictional fields only. No credentials, screenshots, real customer records,
// carrier integration, host input, actual policy save or external effects.
const template=Object.freeze({
 account:'DEMO-ACCOUNT-01',policy:'DEMO-POLICY-01',vehicle:'DEMO-VEHICLE-02',
 effective_date:'2027-01-15',collision:false,comprehensive:false
});
export const fictionalRequest=template;
const keys=['account','policy','vehicle','effective_date','collision','comprehensive'];
const exact=(v,k)=>v!==null&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype&&
 Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const screens=['account_search','account_summary','policy_detail','vehicle_detail','coverage_editor','change_review'];
const viewKeys=['screen','revision','account','policy','vehicle','effective_date','collision','comprehensive','unrelated_coverage_unchanged'];
const observed=(v)=>exact(v,viewKeys)&&screens.includes(v.screen)&&Number.isSafeInteger(v.revision)&&v.revision>=0&&
 ['account','policy','vehicle','effective_date'].every(k=>v[k]===null||typeof v[k]==='string')&&
 ['collision','comprehensive','unrelated_coverage_unchanged'].every(k=>v[k]===null||typeof v[k]==='boolean');
const same=(a,b,fields)=>fields.every(k=>a[k]===b[k]);
const steps=[
 {screen:'account_search',kind:'open_account',target:template.account,why:'Find the requested fictional account before examining policies.'},
 {screen:'account_summary',kind:'open_policy',target:template.policy,why:'Choose the requested policy, not merely the first result.'},
 {screen:'policy_detail',kind:'open_vehicle',target:template.vehicle,why:'Find the specific vehicle before preparing changes.'},
 {screen:'vehicle_detail',kind:'open_coverage_editor',target:'coverage_editor',why:'Inspect the existing coverages before changing them.'},
 {screen:'coverage_editor',kind:'prepare_draft',target:'requested_coverage_fields',why:'Prepare the requested coverages and effective date only.'}
];
export function adviseAgencyStep(request,view){
 const base={schema:'evercraft.live-control.synthetic-agency-advice.v1',native_input_authorized:false,policy_save_authorized:false,external_action_authorized:false};
 const hold=(reason)=>({...base,status:'hold',reason});
 if(!exact(request,keys)||!same(request,template,keys))return hold('unsupported_fictional_request');
 if(!observed(view))return hold('unknown_or_unverified_screen');
 const index=screens.indexOf(view.screen);
 for(const [field,threshold] of [['account',1],['policy',2],['vehicle',3]]){
   // Any visible conflicting identity is a blocker, even on an earlier screen.
   if((view[field]!==null&&view[field]!==request[field])||(index>=threshold&&view[field]!==request[field]))
     return hold('identity_mismatch_or_missing:'+field);
 }
 if(index>=4&&(typeof view.collision!=='boolean'||typeof view.comprehensive!=='boolean'||view.unrelated_coverage_unchanged!==true))
   return hold('coverage_state_unverified');
 if(view.screen==='change_review'){
   if(!same(view,request,['effective_date','collision','comprehensive']))return hold('draft_does_not_match_request');
   return {...base,status:'review_ready',reason:'draft_matches_fictional_request',next:'human_review_only',
     note:'Synthetic request prepared; no policy change submitted.'};
 }
 const step=steps[index];
 return {...base,status:'proposed',revision:view.revision,screen:view.screen,kind:step.kind,target:step.target,
   why:step.why,requires_explicit_operator_confirmation:true};
}
// In-memory acceptance lab: a proposal is bound to the exact observation.
// This does not authenticate the reviewer or perform even mock UI input itself.
export function createAgencyReviewSession({granular=false}={}){
 const advisor=granular?adviseGranularAgencyStep:adviseAgencyStep;
 let pending=null,stopped=false;
 return Object.freeze({
   propose(request,view){
     pending=null;
     if(stopped)return {status:'stopped'};
     const advice=advisor(request,view);
     if(advice.status!=='proposed')return advice;
     const proposal=Object.freeze({...advice});
     pending={proposal,request:{...request},view:{...view}};
     return proposal;
   },
   confirm(proposal,request,view,operatorChoice){
     const saved=pending;pending=null;
     if(stopped||!saved||saved.proposal!==proposal)return {status:'held_no_current_proposal'};
     if(operatorChoice!=='confirm')return {status:'held_operator_did_not_confirm'};
     if(!exact(request,keys)||!same(request,saved.request,keys)||!observed(view)||!same(view,saved.view,viewKeys))
       return {status:'held_observation_or_request_changed'};
     return {status:'confirmed_for_synthetic_rehearsal',kind:proposal.kind,
       reviewer_authenticated:false,native_input_authorized:false,policy_save_authorized:false,external_action_authorized:false};
   },
   stop(){stopped=true;pending=null;},
   takeover(){stopped=true;pending=null;}
 });
}

// Independently check the next fictional screen, not just a success message.
// An unchanged or contradictory observation leaves the prior action unresolved.
export function verifyAgencyOutcome(request,before,proposal,after){
 if(!observed(before)||!observed(after)||after.revision<=before.revision)return false;
 const expected=adviseAgencyStep(request,before);
 if(expected.status!=='proposed'||!proposal||!same(expected,proposal,['screen','revision','kind','target']))return false;
 const index=screens.indexOf(before.screen);
 if(after.screen!==screens[index+1])return false;
 const result=adviseAgencyStep(request,after);
 if(proposal.kind==='prepare_draft')return result.status==='review_ready';
 if(result.status!=='proposed')return false;
 return keys.every(k=>before[k]===null||before[k]===after[k])&&
   (before.unrelated_coverage_unchanged===null||before.unrelated_coverage_unchanged===after.unrelated_coverage_unchanged);
}

// Require a fresh observation matching the last verified synthetic checkpoint.
// A human edit is not an error, but requires a new reconciliation, not automatic
// restoration of previous authority or assumptions.
export function verifyAgencyResume(previousRequest,checkpoint,request,current){
 if(!exact(previousRequest,keys)||!exact(request,keys)||!same(previousRequest,request,keys)||
    !same(request,template,keys)||!observed(checkpoint)||!observed(current)||
    current.revision<=checkpoint.revision)return false;
 return same(checkpoint,current,viewKeys.filter(k=>k!=='revision'))&&
   ['proposed','review_ready'].includes(adviseAgencyStep(request,current).status);
}

// Fresh human navigation may put the same task on a different known screen.
// Reuse the existing advisor's identity and coverage checks. A different
// active account never becomes authorized merely because a person navigated.
export function verifyAgencyReconciliation(previousRequest,checkpoint,request,current){
 if(!exact(previousRequest,keys)||!exact(request,keys)||!same(previousRequest,request,keys)||
    !same(request,template,keys)||!observed(checkpoint)||!observed(current)||
    current.revision<=checkpoint.revision)return false;
 return ['proposed','review_ready'].includes(adviseAgencyStep(request,current).status);
}

// Granular extension of the original fictional workflow. Each field change
// needs its own approval and verified postcondition before the next proposal.
const editKinds=Object.freeze({collision:'set_collision',comprehensive:'set_comprehensive',effective_date:'set_effective_date'});
export function adviseGranularAgencyStep(request,view){
 const base=adviseAgencyStep(request,view);
 if(base.status!=='proposed'||view.screen!=='coverage_editor')return base;
 for(const field of Object.keys(editKinds)){
   if(view[field]!==request[field])return {...base,kind:editKinds[field],target:field,
     why:'Set only '+field+' to the fictional requested value.'};
 }
 return {...base,why:'Open draft review without changing any requested fields.'};
}
export function verifyGranularAgencyOutcome(request,before,proposal,after){
 if(!observed(before)||!observed(after)||after.revision<=before.revision)return false;
 const expected=adviseGranularAgencyStep(request,before);
 if(expected.status!=='proposed'||!proposal||!same(expected,proposal,['screen','revision','kind','target']))return false;
 const field=Object.keys(editKinds).find(k=>editKinds[k]===proposal.kind);
 if(field)return after.screen==='coverage_editor'&&after[field]===request[field]&&
   same(before,after,viewKeys.filter(k=>!['revision',field].includes(k)));
 if(proposal.kind==='prepare_draft'&&!same(before,request,['collision','comprehensive','effective_date']))return false;
 return verifyAgencyOutcome(request,before,proposal,after);
}
