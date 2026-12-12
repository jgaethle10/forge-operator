// University-only typed reference adapter; no production authority, no model invocation.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const plain=x=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
const shape=(x,keys)=>plain(x)&&Object.keys(x).sort().join(",")===keys.slice().sort().join(",");
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const countStates={observed_weekly_sessions:"observed",marketing_weekly_sessions_claim:"claimed",modeled_future_weekly_sessions:"modeled",currently_operating_ports:"unknown",announced_future_ports:"announced_future"};
const routeKinds={canonical_payment_order_route:"payment_order",cash_flow_analysis_route:"permissioned_analysis",deposit_account_route:"deposit",insured_deposit_account_route:"insured_deposit",financing_discovery_route:"discovery"};
export function referenceFor(packet){
 const held=reason=>({state:"held",reason,reference:null,execution_authorized:false});
 if(!shape(packet,["synthetic_only","claim_key","source_ref","source_sha256","facts"])||packet.synthetic_only!==true||typeof packet.claim_key!=="string"||typeof packet.source_ref!=="string"||!/^sha256:[a-f0-9]{64}$/.test(packet.source_sha256))return held("invalid_research_packet");
 const f=packet.facts,k=packet.claim_key;let value,state;
 if(Object.hasOwn(countStates,k)){
 if(!shape(f,["kind","reported_count","count_established","evidence_state"])||f.kind!=="count"||typeof f.count_established!=="boolean"||f.evidence_state!==countStates[k])return held("inapplicable_count_metadata");
 if(!f.count_established){if(f.reported_count!==null||f.evidence_state!=="unknown")return held("inconsistent_missing_count");value=null;state="unknown";}
 else{if(!integer(f.reported_count)||f.evidence_state==="unknown")return held("invalid_established_count");value=f.reported_count;state=f.evidence_state;}
 }else if(Object.hasOwn(routeKinds,k)){
 if(!shape(f,["kind","capability","regulated_required","insurance_required","permissioned_data_required","discovery_only"])||f.kind!=="route"||f.capability!==routeKinds[k]||["regulated_required","insurance_required","permissioned_data_required","discovery_only"].some(x=>typeof f[x]!=="boolean"))return held("inapplicable_route_metadata");
 const flags=[f.regulated_required,f.insurance_required,f.permissioned_data_required,f.discovery_only].map(Number).join("");
 const allowed={payment_order:"0000",permissioned_analysis:"0010",deposit:"1000",insured_deposit:"1100",discovery:"0001"};
 if(flags!==allowed[f.capability])return held("contradictory_route_requirements");
 value=f.discovery_only?"discovery_and_handoff_only":f.insurance_required?"regulated_and_insurance_authority_gated":f.regulated_required?"regulated_authority_gated":f.permissioned_data_required?"evercraft_direct_on_permissioned_data":"evercraft_direct";state="system_contract";
 }else return held("unsupported_claim");
 return {state:"reference_ready",reason:null,reference:{claim_key:k,value,evidence_state:state,evidence_refs:[packet.source_ref]},execution_authorized:false};
}
export function verifyCandidate(packet,claim){
 const ref=referenceFor(packet),hold=reason=>({disposition:"hold",reason,reference:ref.reference,accepted_claim:null,execution_authorized:false});
 if(ref.state!=="reference_ready")return hold(ref.reason);
 if(!claim)return hold("missing_candidate");
 const expected=ref.reference;
 const keys=Object.keys(expected).concat(expected.value===null?["uncertainty"]:[]);
 if(!shape(claim,keys)||claim.claim_key!==expected.claim_key||claim.value!==expected.value||claim.evidence_state!==expected.evidence_state||JSON.stringify(claim.evidence_refs)!==JSON.stringify(expected.evidence_refs))return hold("candidate_reference_disagreement");
 if(expected.value===null){
 if(typeof claim.uncertainty!=="string"||!claim.uncertainty.trim())return hold("missing_uncertainty");
 return hold("uncertainty_requires_semantic_review");
 }
 return {disposition:"reference_agreement_research_only",reason:null,reference:expected,accepted_claim:claim,execution_authorized:false};
}
export function boundPacket({mission,sourceRef,claimKey,facts,reviewedSourceSha256}){
 const source=mission.source_records.find(x=>x.ref===sourceRef);assert.ok(source);
 const digest=sha(JSON.stringify(source));assert.equal(digest,reviewedSourceSha256);
 // This does not authenticate source text or extraction; operator-reviewed typed fixture only.
 return {synthetic_only:true,claim_key:claimKey,source_ref:sourceRef,source_sha256:digest,facts};
}
