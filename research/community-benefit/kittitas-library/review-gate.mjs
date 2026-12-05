// Review-only pure function; receipt strings are references, NOT authenticated proof.
// Caller must verify receipts and authority independently before invoking; no runtime wiring.
export function reviewCampaign(input={}) {
  const key='KITTITAS-LIBRARY-2026';
  const receipt = v => typeof v==='string' && v.trim().length>0;
  const remote = input.travelRequired===false && input.founderCostCents===0 && input.meetingRequired===false && input.physicalEventRequired===false;
  const result = (status,nextAction)=>({schema:'evercraft.community-benefit.review.v1',campaignKey:key,status,nextAction,automaticSend:false,automaticPublish:false,automaticPayment:false,newScheduler:false});
  if(!remote) return result('REMOTE_CONSTRAINT_UNVERIFIED','verify_zero_travel_cost_meeting_event');
  if(input.libraryDecision==='no') return result('CLOSED','record_decline_no_followup');
  if(input.libraryDecision==='not_now') return result('PAUSED','wait_for_library_reopening');
  if(input.libraryDecision==='yes' && !receipt(input.consentReceipt)) return result('CONSENT_UNVERIFIED','verify_written_library_consent');
  if(input.libraryDecision!=='yes'){
    if(receipt(input.sentReceipt)) return result('AWAITING_LIBRARY','review_inbound_only_no_automatic_followup');
    if(input.outboundHold!==false || !receipt(input.outreachReleaseReceipt)) return result('OUTBOUND_HELD','obtain_explicit_single_message_release');
    return result('INTRO_REVIEW_READY','human_review_existing_draft_once');
  }
  if(!receipt(input.targetReceipt)||!Number.isSafeInteger(input.confirmedGoalCents)||input.confirmedGoalCents<=0||input.donationUrl!=='https://www.gofundme.com/f/support-friends-of-the-kittitas-gilmour-library') return result('FUNDING_UNRECONCILED','verify_goal_and_nonprofit_donation_route');
  if(!receipt(input.runtimeAdmissionReceipt)||!receipt(input.browserTestReceipt)||!receipt(input.qrTestReceipt)||!receipt(input.complianceReceipt)||!receipt(input.finalLibraryReleaseReceipt)) return result('RELEASE_HELD','complete_missing_release_evidence');
  return result('HUMAN_RELEASE_REVIEW','review_explicit_publication_scope_no_automatic_publish');
}
