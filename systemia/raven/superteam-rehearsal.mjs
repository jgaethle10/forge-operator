import { createRavenTeamReviewExecutor } from "./team-review-runtime.mjs";

// Historical contribution lanes, not recovered original prompts or commissioned identities.
// This rehearsal uses deterministic local fixtures only; there is no provider injection.
export const REHEARSAL_ROLES = Object.freeze([
  Object.freeze({reviewer_id:"talon",label:"Talon (reconstruction rehearsal)",brief:"Adversarially challenge unsupported conclusions, causal leaps and unsafe action."}),
  Object.freeze({reviewer_id:"sable",label:"Sable (reconstruction rehearsal)",brief:"Audit claims against explicit evidence and retain rejected claims."}),
  Object.freeze({reviewer_id:"mnemosyne",label:"Mnemosyne (reconstruction rehearsal)",brief:"Preserve provenance, contradictions, corrections and reusable lessons."})
]);
export const REHEARSAL_SCHEMA = "evercraft.superteam.rehearsal.v1";
export async function rehearseSuperteam({registry, scenario="baseline"} = {}) {
  const supported = ["baseline","talon_unavailable","sable_unavailable","mnemosyne_unavailable","synthesis_unavailable"];
  if (!supported.includes(scenario)) throw Error("unsupported_rehearsal_scenario");
  const participants=["raven",...REHEARSAL_ROLES.map(r=>r.reviewer_id)];
  for(const id of participants){
    const matches=registry?.agents?.filter(a=>a.id===id) ?? [];
    if(matches.length!==1 || !["sentinel","juniper"].every(d=>matches[0].required_dna?.includes(d))) throw Error("rehearsal_identity_or_dna_missing:"+id);
  }
  const calls=[];
  const fixtures={
    talon:"VERDICT: HOLD. Claimed sale is not a collected payment. Do not initiate external action.",
    sable:"VERDICT: HOLD. Checkout creation is documented in the synthetic packet; payment receipt is absent.",
    mnemosyne:"VERDICT: HOLD. Preserve checkout creation and payment uncertainty as distinct evidence states.",
    synthesis:"FINAL VERDICT: HOLD. All fixture lanes distinguish checkout creation from collected payment. Next action: seek an independently observed receipt."
  };
  const execute=createRavenTeamReviewExecutor({
    roles:REHEARSAL_ROLES,
    requiredReviewerIds:REHEARSAL_ROLES.map(r=>r.reviewer_id),
    now:()=>new Date("2026-12-06T00:00:00.000Z"),
    inferenceAdapter:{async infer({role}){
      calls.push(role);
      if(scenario===role+"_unavailable") throw Error("synthetic lane unavailable");
      if(!Object.hasOwn(fixtures,role)) throw Error("unknown fixture lane");
      return {text:fixtures[role],provider:"synthetic-local-fixture",model:"none",provider_receipt:"synthetic:"+role};
    }}
  });
  const result=await execute({
    schema:"evercraft.nexus.team-review.request.v1",request_id:"superteam-rehearsal-"+scenario,
    mission_key:"SUPERTEAM-000",work_key:"synthetic-commercial-evidence",work_type:"qa",requested_team:"commissioned",
    objective:"SYNTHETIC TEST ONLY. A fictional checkout was created; no payment receipt exists. Review the claim that revenue was collected.",
    constraints:{internal_analysis_only:true,read_only:true,no_external_messages:true,no_publication:true,no_deployment:true,no_purchase:true,no_payment:true,no_account_changes:true,no_credential_return:true}
  });
  // The inner generic executor receipt is intentionally not exported as real evidence.
  return {schema:REHEARSAL_SCHEMA,scenario,synthetic:true,commissioning_evidence_eligible:false,
    historical_identity_verified:false,dna_runtime_verified:false,execution_authorized:false,
    participants,fixture_calls:calls,review_status:result.status,
    missing_required_reviewers:result.missing_required_reviewers??[],
    results:result.results.map(({reviewer_id,status,text})=>({reviewer_id,status,text})),
    summary:result.summary??null,external_provider_calls:0};
}
