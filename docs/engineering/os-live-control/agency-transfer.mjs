// Known fictional interface adapters. Explicit semantic mappings, not visual AI.
import {adviseAgencyStep} from './agency-workflow.mjs';
const exact=(v,keys)=>v&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export function normalizeAgencyLayout(input){
 if(!exact(input,['layout','revision','fields'])||!Number.isSafeInteger(input.revision)||input.revision<0)return null;
 const f=input.fields;
 let account,policy,vehicle;
 if(input.layout==='classic'&&exact(f,['account','policy','vehicle']))({account,policy,vehicle}=f);
 else if(input.layout==='compact'&&exact(f,['customer','contract','insured_item']))({customer:account,contract:policy,insured_item:vehicle}=f);
 else return null;
 if([account,policy,vehicle].some(v=>typeof v!=='string'||!v))return null;
 return {screen:'vehicle_detail',revision:input.revision,account,policy,vehicle,effective_date:null,
 collision:null,comprehensive:null,unrelated_coverage_unchanged:null};
}
export function evaluateTransferredHint(request,input,result){
 const base={native_input_authorized:false,external_action_authorized:false,learned_generalization_verified:false};
 const held=reason=>({...base,status:'hold',reason});
 const view=normalizeAgencyLayout(input);
 if(!view)return held('unknown_interface');
 const local=adviseAgencyStep(request,view);
 if(local.status!=='proposed')return held(local.reason);
 if(!result||result.namespace!=='systemia'||result.kind!=='synthetic_procedure_candidate'||
 result.entity_ref!=='os-live-control:synthetic-navigation:account_summary:vehicle_detail'||
 result.predicate!=='next_proposal_candidate'||result.evidence_state!=='modeled'||
 result.content_trust_state!=='derived_summary'||result.content_is_instruction!==false||
 result.source_authority_inherited!==false||result.active_conflict_present!==false)
   return held('missing_conflicted_or_incompatible_hint');
 if(result.claim_value!==local.kind)return held('hint_disagrees_with_current_advisor');
 return {...base,status:'candidate_matches',proposal:local,view,requires_explicit_operator_confirmation:true};
}
