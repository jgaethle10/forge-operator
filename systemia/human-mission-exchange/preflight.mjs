// Pure preflight only. Never accepts an identity, allocates funds, or dispatches work.
// Inputs are assertions from a hypothetical trusted upstream; not authentication.
const lanes=Object.freeze(["findmypart_public_research","mobile_qa","public_source_verification","creative_review"]);
const required=["adultEligibilityReviewed","optInRecorded","classificationReviewed","compensationReviewed","privateAccessReviewed","scopeApproved","fundsReserved","reviewerAssigned","dedupeCleared"];
const forbidden=["outreach","purchase","production_write","private_customer_data","physical_experiment","publish","credential_access"];
const cents=n=>Number.isSafeInteger(n)&&n>0;
const id=s=>typeof s==="string"&&/^[a-zA-Z0-9_-]{1,80}$/.test(s);
export function assessCandidate(input){
  const c=input&&typeof input==="object"?input:{};
  const blockers=[];
  if(c.mode!=="adult_paid_pilot")blockers.push("paid_pilot_only");
  if(!id(c.missionId))blockers.push("invalid_mission_id");
  if(!lanes.includes(c.lane))blockers.push("lane_not_allowed");
  if(!Number.isSafeInteger(c.minutes)||c.minutes<1||c.minutes>60)blockers.push("invalid_timebox");
  for(const k of required)if(c[k]!==true)blockers.push(k);
  if(!cents(c.reservedCents)||!cents(c.maxPayCents)||c.reservedCents<c.maxPayCents)blockers.push("funding_not_covered");
  if(!cents(c.reviewedMinimumCents)||!cents(c.maxPayCents)||c.maxPayCents<c.reviewedMinimumCents)blockers.push("compensation_floor_not_covered");
  if(!Array.isArray(c.prohibitedActions)||!forbidden.every(k=>c.prohibitedActions.includes(k)))blockers.push("prohibited_actions_incomplete");
  if(c.outboundEnabled!==false)blockers.push("outbound_must_remain_disabled");
  if(c.educationOnly!==false)blockers.push("education_separation_required");
  return Object.freeze({schema:"evercraft.human-mission-exchange.preflight.v0",missionId:id(c.missionId)?c.missionId:null,state:blockers.length?"held":"candidate_review_ready",blockers:Object.freeze(blockers),dispatchAuthorized:false,realWorkAssigned:false,paymentAuthorized:false,authorityVerified:false});
}
export function heartbeatProjection(receipts){
  const list=Array.isArray(receipts)?receipts:[];
  const unique=new Map();
  for(const r of list){
    if(r?.schema!=="evercraft.human-mission-exchange.preflight.v0"||!id(r.missionId)||!["held","candidate_review_ready"].includes(r.state)||r.dispatchAuthorized!==false||r.realWorkAssigned!==false||r.paymentAuthorized!==false||r.authorityVerified!==false||!Array.isArray(r.blockers)||(r.state==="held")!==Boolean(r.blockers.length))continue;
    // Conflicting observations are conservatively held; duplicates cannot inflate totals.
    if(!unique.has(r.missionId)||r.state==="held")unique.set(r.missionId,r.state);
  }
  const states=[...unique.values()];
  return {schema:"evercraft.human-mission-exchange.heartbeat-candidate.v0",scope:"preflight_only_untrusted_assertions",held:states.filter(s=>s==="held").length,reviewReady:states.filter(s=>s==="candidate_review_ready").length,verifiedWork:0,assignedWork:0,paidWork:0,dispatchAuthorized:false,schedulerCreated:false};
}
export const pilotPolicy=Object.freeze({lanes,required:Object.freeze(required),forbidden:Object.freeze(forbidden),maxMinutes:60,educationSeparated:true,adultOnlyPilot:true});
