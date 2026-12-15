// Shadow specialist nomination; never passes a prompt to a registered worker.
import {createHash} from 'node:crypto';
import {compilePromptCandidate} from './compile.mjs';
import {resolveMultiplicationContract} from '../saban/multiplier.mjs';
import {validateMultiplicationContract} from '../saban/admission.mjs';
const hash=v=>'sha256:'+createHash('sha256').update(JSON.stringify(v)).digest('hex');
const roles=Object.freeze(['engine_architect','provenance_guard']);
export function nominateSpecialists({report,registry,now=new Date()}={}){
 const held=reason=>({schema:'evercraft.forge.specialist-handoff.v1',state:'held',reason,dispatch_authorized:false,execution_performed:false});
 const result=compilePromptCandidate({report,now});
 if(result.state!=='candidate_compiled')return held(result.reason);
 const candidate=result.candidate;
 // The existing World Engine adapter does not accept language-model prompts.
 // This is a role-fit nomination only; no claim of compatible workload or active agent.
 if(candidate.action_key!=='review_next_bounded_world_radio_engineering_increment')return held('no_reviewed_specialist_mapping');
 if(registry?.schema!=='evercraft.saban.multiplication-registry.v1'||!Array.isArray(registry.software))return held('registry_unavailable');
 let contract;
 try{
  if(registry.software.filter(x=>x?.software_id==='world-engine-review').length!==1)return held('ambiguous_registry_identity');
  contract=resolveMultiplicationContract('world-engine-review',registry);
  if(contract.software_id!=='world-engine-review'||contract.adapter!=='systemia/world-engine/saban-adapter.mjs'||!validateMultiplicationContract(contract).valid)return held('invalid_registered_contract');
 }catch{return held('invalid_registered_contract')}
 const s=contract.side_effects;
 if(s?.default!=='deny'||['external_network','production_provider_calls','automatic_publication','payment_obligation','canon_mutation','production_mutation'].some(k=>s[k]!==false))return held('unsafe_registered_contract');
 if(!Array.isArray(contract.roles)||roles.some(r=>!contract.roles.includes(r)))return held('registered_role_missing');
 const nominations=roles.map(role=>({software_id:contract.software_id,role,
  role_ref:'saban:'+contract.software_id+':'+role,
  purpose:role==='engine_architect'?'Assess architecture fit and measurable engineering acceptance.':'Review evidence lineage, unsupported claims and source boundaries.',
  prompt_adapter_compatible:false,individual_runtime_verified:false,dispatch_authorized:false}));
 const body={schema:'evercraft.forge.specialist-handoff.v1',state:'review_only_nomination',
  decision_ref:candidate.decision_ref,prompt_ref:candidate.prompt_ref,
  registry_ref:hash(registry),nominations,context_state:'unresolved',
  requires:['trusted_context_resolution','individual_identity_and_live_capability_readback','prompt_compatible_adapter','systemia_admission'],
  dispatch_authorized:false,execution_performed:false,model_invoked:false};
 return {...body,handoff_ref:hash(body)};
}
