// Source-only organic creator pool simulator. No receipt verifier, ledger or payment authority.
import { planHomeParticipation } from "./engine.mjs";
const ref = x => typeof x === "string" && /^[a-zA-Z0-9:_.\/-]{1,160}$/.test(x);
const lanes = new Set(["advertising","membership","external_platform"]);
const cmp = (a,b) => a<b?-1:a>b?1:0;
export function planOrganicCreatorPool({period_id, revenue_lane, campaign, activity = []} = {}) {
  if (!ref(period_id) || !lanes.has(revenue_lane)) throw Error("invalid_pool_scope");
  if (!Array.isArray(activity) || activity.length>10000) throw Error("invalid_activity");
  // Preserve existing 60/10/5/25 simulated split. No distribution/community claims in this pool.
  const base=planHomeParticipation({campaign:{...campaign,creator:{participant_id:"simulation:pool",adult_verified:true,review_state:"approved",consent_recorded:true,fraud_review:"clear"}}});
  const result={schema:"evercraft.home.organic-pool.v0.1",period_id,revenue_lane,status:base.status,
    hold_reason:base.hold_reason??null,revenue_basis_cents:base.revenue_basis_cents,
    platform_allocation_cents:base.platform_allocation_cents,unallocated_cents:base.unallocated_cents,
    creator_pool_cents:null,allocations:[],rejected_activity:[],payouts_enabled:false,
    financial_authority_granted:false, input_evidence_state:"caller_asserted_not_independently_verified",
    boundary:"Simulation only; no payable, custody, guaranteed rate, or money movement."};
  if(base.status!=="simulation_only") return result;
  const pool=base.allocations.find(x=>x.role==="creator").amount_cents;
  result.creator_pool_cents=pool;
  const duplicates=new Map();
  for(const row of activity) for(const field of ["activity_id","proof_ref"]) {
    const key=field+":"+String(row?.[field]??"");duplicates.set(key,(duplicates.get(key)??0)+1);
  }
  const weights=new Map();
  for(const row of activity) {
    let why=null;
    if(!row || !["activity_id","proof_ref","content_id","creator_id"].every(k=>ref(row[k]))) why="invalid_reference";
    else if(["activity_id","proof_ref"].some(k=>duplicates.get(k+":"+row[k])>1)) why="duplicate_activity_or_proof";
    else if(row.period_id!==period_id || row.revenue_lane!==revenue_lane) why="scope_mismatch";
    else if(row.adult_verified!==true || row.consent_recorded!==true || row.rights_confirmed!==true || row.review_state!=="approved" || row.fraud_review!=="clear") why="eligibility_hold";
    else if(row.metric!==(revenue_lane==="membership"?"qualified_member_attention":"qualified_content_attention") || !Number.isSafeInteger(row.units) || row.units<1 || row.units>1000000000) why="invalid_metric";
    if(why){result.rejected_activity.push({activity_id:row?.activity_id??null,reason:why});continue;}
    weights.set(row.creator_id,(weights.get(row.creator_id)??0n)+BigInt(row.units));
  }
  const total=[...weights.values()].reduce((a,b)=>a+b,0n);
  if(!total){result.unallocated_cents+=pool;return result;}
  const portions=[...weights].map(([creator_id,w])=>({creator_id,amount_cents:Number(BigInt(pool)*w/total),remainder:BigInt(pool)*w%total}));
  let rest=pool-portions.reduce((s,x)=>s+x.amount_cents,0);
  portions.sort((a,b)=>a.remainder===b.remainder?cmp(a.creator_id,b.creator_id):a.remainder>b.remainder?-1:1);
  for(const p of portions){if(rest===0)break;p.amount_cents++;rest--;}
  result.allocations=portions.sort((a,b)=>cmp(a.creator_id,b.creator_id)).map(({creator_id,amount_cents})=>({creator_id,amount_cents,status:"simulated_not_payable"}));
  if(result.allocations.reduce((s,x)=>s+x.amount_cents,0)+result.unallocated_cents+result.platform_allocation_cents!==result.revenue_basis_cents) throw Error("pool_conservation_failure");
  return result;
}
