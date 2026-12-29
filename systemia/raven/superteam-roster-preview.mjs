// Read-only candidate roster preview. Does not edit history, compile runtime prompts,
// commission identities, admit missions, dispatch work, or schedule anything.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
export function materialize(base,plan,blobSha) {
  const fail=why=>{throw new Error(why)};
  if(plan.schema!=="evercraft.superteam.roster-evolution.v1"||plan.status!=="candidate_not_commissioned")fail("invalid_candidate_status");
  const ids=base.profiles.map(p=>p.agent_id);
  if(ids.length!==24||new Set(ids).size!==24||plan.baseline.count!==24||plan.baseline.profile_blob_sha!==blobSha||JSON.stringify(ids)!==JSON.stringify(plan.baseline.agent_ids))fail("baseline_mismatch");
  const changed=plan.expansions.map(p=>p.agent_id),added=plan.additions.map(p=>p.agent_id);
  if(JSON.stringify([...changed].sort())!==JSON.stringify(["hudson","kaidance"])||JSON.stringify([...added].sort())!==JSON.stringify(["aiden","anniston","kennedy","leiland"]))fail("unexpected_identity_change");
  for(const p of [...plan.expansions,...plan.additions]){
    if(typeof p.mandate!=="string"||!p.mandate.trim()||!p.source_refs?.length||!p.evaluation?.case||!p.evaluation?.expected||!["sentinel","juniper"].every(x=>p.required_dna?.includes(x)))fail("incomplete_candidate");
    if(!["identity_binding_verified","live_execution_verified","execution_authorized","external_side_effects_authorized","commissioning_evidence_eligible"].every(k=>p[k]===false))fail("authority_escalation");
  }
  if(plan.expansions.some(p=>p.change_kind!=="expand_existing"||!ids.includes(p.agent_id))||plan.additions.some(p=>p.change_kind!=="new_candidate"||ids.includes(p.agent_id)))fail("invalid_change_kind");
  const overlay=new Map(plan.expansions.map(p=>[p.agent_id,p]));
  const profiles=[...base.profiles.map(p=>overlay.has(p.agent_id)?{...p,...overlay.get(p.agent_id),historical_role_basis:p.historical_role_basis,original_prompt_status:p.original_prompt_status}:p),...plan.additions];
  if(plan.proposed_count!==28||profiles.length!==28||new Set(profiles.map(p=>p.agent_id)).size!==28)fail("invalid_roster_size");
  return {schema:"evercraft.superteam.roster-preview.v1",status:"candidate_not_commissioned",execution_authorized:false,profiles};
}
export function readCandidateRoster(){
 const raw=readFileSync(new URL('./superteam-modern-profiles.json',import.meta.url));
 const blobSha=createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex');
 const plan=JSON.parse(readFileSync(new URL('./superteam-roster-evolution-20261215.json',import.meta.url),'utf8'));
 return materialize(JSON.parse(raw.toString('utf8')),plan,blobSha);
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){const r=readCandidateRoster();console.log(JSON.stringify({status:r.status,count:r.profiles.length,agent_ids:r.profiles.map(p=>p.agent_id),execution_authorized:r.execution_authorized},null,2));}
