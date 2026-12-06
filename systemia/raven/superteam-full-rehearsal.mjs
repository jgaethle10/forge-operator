import { createRavenTeamReviewExecutor } from "./team-review-runtime.mjs";

// Proposed rehearsal groups, not a recovered historical organization chart.
// Systemia and Raven are control-plane roles, not duplicate specialist calls.
export const GROUPS = Object.freeze([
 Object.freeze({id:"commercial-operations",members:Object.freeze(["hudson","atlas","aster","meridian","kaidance","saban","solstice","oracle"])}),
 Object.freeze({id:"research-engineering",members:Object.freeze(["haley","maple","prometheus","archimedes","forge","rivet","tempo","lattice"])}),
 Object.freeze({id:"evidence-creative",members:Object.freeze(["talon","sable","mnemosyne","sage","vesper","scribe","fallen","melody"])})
]);
const allMembers = GROUPS.flatMap(g=>g.members);
const controls = ["systemia","raven"];
const constraints = Object.freeze({internal_analysis_only:true,read_only:true,no_external_messages:true,no_publication:true,no_deployment:true,no_purchase:true,no_payment:true,no_account_changes:true,no_credential_return:true});

export function planFullTeamRehearsal(registry) {
 const agents=registry?.agents;
 const expected=[...controls,...allMembers];
 if(!Array.isArray(agents)||agents.length!==expected.length||
   new Set(agents.map(a=>a?.id)).size!==expected.length||
   !expected.every(id=>agents.some(a=>a.id===id))) throw Error("full_team_roster_mismatch");
 for(const a of agents) if(!["sentinel","juniper"].every(d=>Array.isArray(a.required_dna)&&a.required_dna.includes(d))) throw Error("missing_dna:"+a.id);
 return {schema:"evercraft.superteam.full-rehearsal-plan.v1",synthetic:true,execution_authorized:false,
  controls:controls.map(id=>({id,mode:id==="systemia"?"admission_simulation":"group_synthesis_fixture"})),
  groups:GROUPS.map(g=>({id:g.id,roles:g.members.map(id=>{
   const a=agents.find(a=>a.id===id);
   const historical=a.historical_contribution?.lane;
   return {reviewer_id:id,label:a.name+" (reconstruction rehearsal)",
    brief:"Review the synthetic packet using the documented or reported lane: "+(historical||a.reported_role||"unknown")+". Do not claim historical identity or original prompt recovery.",
    evidence_basis:historical?"historical_contribution":"reported_role_only",
    formal_role_pending:/pending|unverified/i.test(a.reported_role||"")};
  })})),
  participants:expected};
}

export async function rehearseFullTeam({registry,unavailable=[]}={}) {
 const plan=planFullTeamRehearsal(registry);
 if(!Array.isArray(unavailable)||new Set(unavailable).size!==unavailable.length||
    unavailable.some(id=>![...allMembers,"raven","systemia"].includes(id))) throw Error("invalid_failure_fixture");
 const calls=[];
 const report=(state,groups,missing)=>({schema:"evercraft.superteam.full-rehearsal.v1",synthetic:true,
  participants:plan.participants,groups,fixture_calls:calls,review_status:state,missing_participants:missing,
  commissioning_evidence_eligible:false,historical_identity_verified:false,dna_runtime_verified:false,
  execution_authorized:false,external_provider_calls:0});
 if(unavailable.includes("systemia")) return report("blocked",[],["systemia"]);
 const results=await Promise.all(plan.groups.map(async group=>{
  const execute=createRavenTeamReviewExecutor({
   roles:group.roles,requiredReviewerIds:group.roles.map(r=>r.reviewer_id),
   now:()=>new Date("2026-12-06T00:00:00Z"),
   inferenceAdapter:{async infer({role}){
    const identity=role==="synthesis"?"raven":role;
    calls.push({group:group.id,identity});
    if(unavailable.includes(identity))throw Error("fixture unavailable");
    return {text:role==="synthesis"?"SYNTHETIC HOLD: no collected payment evidence.":"SYNTHETIC HOLD ("+identity+"): verify evidence before action.",provider:"synthetic-fixture",model:"none"};
   }}
  });
  const r=await execute({schema:"evercraft.nexus.team-review.request.v1",
   request_id:"full-team-fixture:"+group.id,mission_key:"SUPERTEAM-000",work_key:group.id,
   work_type:"qa",requested_team:"commissioned",objective:"SYNTHETIC ONLY: fictional checkout created, no payment receipt. Do not claim revenue.",constraints});
  return {id:group.id,status:r.status,reviewers:r.results.map(x=>({id:x.reviewer_id,status:x.status})),
    missing:r.results.filter(x=>x.status!=="completed").map(x=>x.reviewer_id),
    synthesis_completed:r.status==="completed",summary:r.summary??null};
 }));
 const missing=[...new Set(results.flatMap(g=>g.missing))];
 if(unavailable.includes("raven"))missing.push("raven");
 return report(results.every(g=>g.status==="completed")?"completed":"blocked",results,missing);
}
