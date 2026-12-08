import {createHash} from "node:crypto";
import {validateExperimentalPlan} from "./experimental-constraints.mjs";

const hash=value=>"sha256:"+createHash("sha256").update(JSON.stringify(value)).digest("hex");

// Narrow, deterministic correction proposals for the impossible fixed-volume,
// fixed-depth, varied-area contract. These are hypothetical designs, not
// observed measurements. Never change environmental or replication assertions.
export function proposeGeometryCorrections(plan){
 const before=validateExperimentalPlan(plan);
 const candidates=[];
 let reason="no_supported_geometry_conflict";
 const codes=new Set(before.findings.map(f=>f.code));
 const supported=plan.factors.area_cm2==="varied"&&plan.factors.depth_cm==="fixed"&&plan.factors.volume_cm3==="fixed"&&codes.has("GEOMETRY_COUPLING");
 if(supported&&codes.has("FACTOR_DECLARATION_MISMATCH")){
  reason="declared_anchors_or_area_variation_inconsistent";
 }else if(supported){
  reason="two_geometry_tradeoffs_proposed";
  for(const option of ["preserve_declared_depth","preserve_declared_volume"]){
   const keepDepth=option==="preserve_declared_depth";
   const proposed=structuredClone(plan);
   const anchor=keepDepth?plan.conditions[0].depth_cm:plan.conditions[0].volume_cm3;
   const derived=keepDepth?"volume_cm3":"depth_cm";
   const fixed=keepDepth?"depth_cm":"volume_cm3";
   proposed.factors[derived]="derived";
   for(const c of proposed.conditions){
    c[fixed]=anchor;
    c[derived]=keepDepth?c.area_cm2*anchor:anchor/c.area_cm2;
   }
   let after;
   try{after=validateExperimentalPlan(proposed)}catch{
    // Derived values can exceed the existing numeric contract. No clipping.
    candidates.push({option,state:"outside_supported_numeric_contract",plan:null,review:null});
    continue;
   }
   const changes=[];
   if(plan.factors[derived]!==proposed.factors[derived])changes.push({path:"factors."+derived,before:plan.factors[derived],after:proposed.factors[derived]});
   for(let i=0;i<plan.conditions.length;i++)for(const field of [fixed,derived]){
    if(plan.conditions[i][field]!==proposed.conditions[i][field])changes.push({path:"conditions."+i+"."+field,before:plan.conditions[i][field],after:proposed.conditions[i][field]});
   }
   const state=after.status==="inconsistent"?"inconsistent":after.status==="review_required"?"review_required":"declared_constraints_consistent";
   candidates.push({option,state,anchor:{field:fixed,value:anchor,condition_index:0},plan:proposed,changes,review:after,
    limitation:keepDepth?"Volume changes with area; isolated causal effect is not established.":"Depth changes with area; independent depth intervention or justified analysis is required."});
  }
 }
 const core={schema:"evercraft.research.geometry-correction-review.v1",rule_set:"water_geometry_corrections_v1",original_review_sha256:before.receipt_hash,original_status:before.status,reason,
  candidates:candidates.map(c=>({option:c.option,state:c.state,review_sha256:c.review?.receipt_hash??null,proposal_sha256:hash(c)})),scientific_validation:"not_performed",human_verified:false,selected_option:null,external_side_effects_authorized:false};
 return {original_review:before,candidates,receipt:{...core,receipt_hash:hash(core)}};
}
