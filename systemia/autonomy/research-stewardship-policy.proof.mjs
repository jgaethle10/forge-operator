import { assessResearchStewardship } from './research-stewardship-policy.mjs';
function runSyntheticProof(assess) {
  const sample = () => ({now:1000,mission:{id:"synthetic",owner:"synthetic-owner",scope_digest:"synthetic-scope",risk:"R0",action:"research",stop_work:false,compute_budget:10,compute_used:2,compute_requested:3},decision:{policy:"ESHS-001-v1",mission_id:"synthetic",owner:"synthetic-owner",scope_digest:"synthetic-scope",risk:"R0",action:"research",stop_work:false,issued_at:900,expires_at:1100,receipt_ref:"synthetic-receipt",data_rights:"cleared",ip_rights:"cleared",safety:"cleared",external_review:"cleared_or_not_required",human_review:"verified",independent_review:"verified",independent_validation:"verified",release_review:"verified",deployment_review:"verified",rollback_plan:"verified",access_plan:"verified"}});
  const cases = [
    ["baseline",()=>{},"eligible_for_existing_authorization_review"],
    ["stop work",x=>{x.mission.stop_work=true},"stop_or_unknown"],
    ["unknown stop work",x=>{delete x.mission.stop_work},"stop_or_unknown"],
    ["R3",x=>{x.mission.risk="R3"},"risk_hold"],
    ["unknown risk",x=>{x.mission.risk="R4"},"risk_hold"],
    ["scope mismatch",x=>{x.decision.scope_digest="changed"},"decision_binding_mismatch"],
    ["owner mismatch",x=>{x.decision.owner="changed"},"decision_binding_mismatch"],
    ["mission mismatch",x=>{x.decision.mission_id="changed"},"decision_binding_mismatch"],
    ["policy mismatch",x=>{x.decision.policy="old"},"decision_binding_mismatch"],
    ["action mismatch",x=>{x.mission.action="disclose"},"decision_binding_mismatch"],
    ["expired",x=>{x.decision.expires_at=1000},"decision_time_invalid"],
    ["future issue",x=>{x.decision.issued_at=1001},"decision_time_invalid"],
    ["data rights",x=>{delete x.decision.data_rights},"clearance_missing"],
    ["IP rights",x=>{x.decision.ip_rights="unknown"},"clearance_missing"],
    ["safety",x=>{x.decision.safety="held"},"clearance_missing"],
    ["external approval",x=>{delete x.decision.external_review},"external_review_missing"],
    ["compute cap",x=>{x.mission.compute_requested=9},"compute_budget_hold"],
    ["negative usage",x=>{x.mission.compute_used=-1},"compute_budget_hold"],
    ["unknown budget",x=>{delete x.mission.compute_budget},"compute_budget_hold"],
    ["R1 human",x=>{x.mission.risk=x.decision.risk="R1";delete x.decision.human_review},"human_review_missing"],
    ["R2 independent",x=>{x.mission.risk=x.decision.risk="R2";delete x.decision.independent_review},"independent_review_missing"],
    ["disclose validation",x=>{x.mission.action=x.decision.action="disclose";delete x.decision.independent_validation},"release_review_missing"],
    ["deployment rollback",x=>{x.mission.action=x.decision.action="deploy";delete x.decision.rollback_plan},"deployment_review_missing"],
    ["deployment access",x=>{x.mission.action=x.decision.action="deploy";delete x.decision.access_plan},"deployment_review_missing"],
    ["bounded deployment",x=>{x.mission.action=x.decision.action="deploy"},"eligible_for_existing_authorization_review"]
  ];
  for (const [name,mutate,expected] of cases) {
    const x=sample();mutate(x);
    const result=assess(x,()=>true);
    if (result.execution_authorized !== false || (result.status !== expected && result.reason !== expected)) throw Error(name);
  }
  for(const [name,verifier,expected] of [["rejected verifier",()=>false,"authority_unverified"],["async verifier",async()=>true,"authority_unverified"],["throwing verifier",()=>{throw Error("synthetic secret")},"verification_error"],["missing verifier",undefined,"unverified_context"]]) {
    const r=assess(sample(),verifier);
    if(r.reason!==expected || r.execution_authorized!==false || JSON.stringify(r).includes("synthetic"))throw Error(name);
  }
  return cases.length+4;
}
console.log(`${runSyntheticProof(assessResearchStewardship)} synthetic cases passed`);
