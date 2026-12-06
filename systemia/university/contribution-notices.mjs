// Fixture-only transition planner for the existing Evercraft Relay.
 // No Relay import, credentials, persistence, targeting, or sending.
import {createHash} from 'node:crypto';
import {evaluateBoundContributionScenario} from './contribution-attribution.mjs';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const held=reason=>({schema:'evercraft.contribution.notice-plan.v1',state:'held',reason,simulation:true,dispatch_authorized:false,drafts:[]});
const eventTuple=e=>[e.id,e.kind,e.line,e.release,e.release_manifest_sha256,e.currency,e.date,e.amount_cents];
function uniqueEvents(events){
 const seen=new Set(),out=[];
 for(const e of events){if(!seen.has(e.id)){seen.add(e.id);out.push(eventTuple(e))}}
 return out;
}
function eligibleSales(input,contributor){
 const terms=input.agreements.filter(a=>a.contributor===contributor);
 return new Set(input.events.filter(e=>e.kind==='sale'&&terms.some(a=>a.from<=e.date&&a.through>=e.date)).map(e=>e.line)).size;
}
const copy={
 release_linked:['Contribution update','A contribution has reached a reviewed product-release milestone. Open your private contribution workspace for details.'],
 first_eligible_sale:['Commercial activity update','A contribution has reached an eligible commercial activity milestone. Review the private contribution workspace for details.'],
 earnings_adjusted:['Contribution activity update','Your contribution activity has changed. Review your private contribution workspace for details.']
};
export function planFixtureContributionNotices({previous=null,current}={}){
 const now=evaluateBoundContributionScenario(current);
 if(now.state!=='calculated_fixture')return held('current_'+now.reason);
 const after=uniqueEvents(current.events);
 let before=[],old=null;
 if(previous!==null){
   old=evaluateBoundContributionScenario(previous);
   if(old.state!=='calculated_fixture')return held('previous_'+old.reason);
   if(old.attribution_sha256!==now.attribution_sha256)return held('attribution_revision_requires_review');
   before=uniqueEvents(previous.events);
   if(before.length>after.length||before.some((e,i)=>JSON.stringify(e)!==JSON.stringify(after[i])))return held('receipt_history_rewritten');
 }
 const checkpoint=hash(['fixture-contribution-notices.v1',now.attribution_sha256,after]);
 const drafts=[];
 for(const row of now.result.rows){
   const prev=old?.result.rows.find(r=>r.contributor===row.contributor);
   const salesNow=eligibleSales(current,row.contributor);
   const salesBefore=previous?eligibleSales(previous,row.contributor):0;
   let kind=null;
   if(salesNow>0&&salesBefore===0)kind='first_eligible_sale';
   else if(!old)kind='release_linked';
   else if(!prev||prev.net_share_cents!==row.net_share_cents||prev.refund_adjustment_cents!==row.refund_adjustment_cents||salesNow!==salesBefore)kind='earnings_adjusted';
   if(!kind)continue;
   const [title,body]=copy[kind];
   // Deliberately not a valid Relay intent. No routable recipient, URL or account data.
   drafts.push({schema:'evercraft.contribution.notice-draft.v1',simulation:true,dispatch_authorized:false,
     fixture_contributor:row.contributor,kind,dedupe_key:'fixture-contribution:'+hash([checkpoint,row.contributor,kind]),
     relay_template:{suggested_product:'engineer',suggested_purpose:'transactional',suggested_priority:'low',title_preview:'Simulation only: '+title,body_preview:'Fictional example. '+body},
     required_before_delivery:['authenticated_principal_binding','verified_source_receipts','consent_and_authority','durable_outbox_and_relay_receipt']});
 }
 return {schema:'evercraft.contribution.notice-plan.v1',state:'fixture_planned',simulation:true,dispatch_authorized:false,checkpoint_sha256:checkpoint,drafts};
}
