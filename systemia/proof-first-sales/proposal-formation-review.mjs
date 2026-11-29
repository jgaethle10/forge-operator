// Proposal formation is a restricted review step, not a quote, bid or award.
// Rule packs are authored against buyer documents; no automatic general-RFP parser claim.
import {createHash} from 'node:crypto';
export const DOCOMOMO=Object.freeze({
 key:'docomomo-website',buyer:'Docomomo US/MN',
 source:'https://www.docomomo-us-mn.org/uploads/5/1/7/7/51772709/docomomo-us-mn_rfp_forwebdevelopment_postedoctober2026_v1-1.pdf',
 announcement:'https://www.docomomo-us-mn.org/news/docomomo-usmn-announces-formal-request-for-proposals-for-website-overhaul',
 deadline:'2026-12-02T05:59:00Z',budget:{currency:'USD',min:19000,max:25000,contingent:true},
 tasks:[
 {key:'planning',page:3,anchors:['task one','planning and direction setting'],window:'January 2027',deliverable:'Discovery, content inventory and approved visual direction',acceptance:'Committee approves sitemap, inventory and design board',depends_on:[]},
 {key:'design',page:3,anchors:['task two','website visual and structural design'],window:'January–February 2027',deliverable:'Responsive templates and navigation design',acceptance:'Approved layouts tested at desktop and mobile widths',depends_on:['planning']},
 {key:'cms',page:3,anchors:['task three','coding and cms development'],window:'February–March 2027',deliverable:'Staging CMS, editorial roles, archive and event features',acceptance:'Volunteer editing, access controls and event workflow demonstrated',depends_on:['design']},
 {key:'migration',page:3,anchors:['task four','migrate website to new cms'],window:'March–May 2027',deliverable:'Content and URL migration, accessibility QA and handover',acceptance:'Inventory reconciliation, redirect checks and agreed accessibility review',depends_on:['cms']}
 ],
 requirements:[
 {key:'inventory',page:2,anchors:['150 static pages'],task:'planning',deliverable:'Inventory and migration exceptions'},
 {key:'mobile',page:2,anchors:['mobile','tablet'],task:'design',deliverable:'Responsive presentation'},
 {key:'editorial',page:2,anchors:['admin access','news'],task:'cms',deliverable:'Volunteer role and publishing tests'},
 {key:'events',page:2,anchors:['events module','eventbrite'],task:'cms',deliverable:'Event archive and optional ticketing feasibility'},
 {key:'crm',page:2,anchors:['neon crm'],task:'cms',deliverable:'Membership access integration feasibility',gate:'National CRM owner API and sandbox permission'},
 {key:'redirects',page:2,anchors:['redirects','urls'],task:'migration',deliverable:'Legacy URL map and link tests'},
 {key:'seo',page:2,anchors:['analytics','search engine optimization'],task:'migration',deliverable:'Analytics and search migration checks'},
 {key:'accessibility',page:2,anchors:['assistive technology','508'],task:'migration',deliverable:'Accessibility test plan and remediation evidence'},
 {key:'manual_migration',page:3,anchors:['automated tools','volunteers'],task:'migration',deliverable:'Exception queue and volunteer training'}
 ],
 submission:[
 {key:'cover_and_interest',page:4,anchors:['title page','letter of interest']},
 {key:'firm_qualifications',page:4,anchors:['firm profile and qualifications']},
 {key:'references_or_examples',page:4,anchors:['client references','past projects']},
 {key:'named_staff',page:4,anchors:['key people']},
 {key:'task_pricing',page:4,anchors:['fees','method of payment']}
 ]
});
const digest=x=>createHash('sha256').update(x).digest('hex');
const norm=x=>x.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
function verifyRow(row,pages){
 const p=pages[row.page-1];
 const matched=typeof p==='string'&&row.anchors.every(a=>(' '+norm(p)+' ').includes(' '+norm(a)+' '));
 return {key:row.key,page:row.page,anchor_check:matched?'present':'missing',page_sha256:typeof p==='string'?digest(p):null};
}
export function formProposalReview({pages,sourceSha,now=new Date(),portfolio,costs=null}={}){
 if(!Array.isArray(pages)||pages.length!==4||pages.some(p=>typeof p!=='string'||p.length>40000)||! /^[a-f0-9]{64}$/.test(sourceSha||'')||!Number.isFinite(+now))throw Error('proposal_source_hold');
 const spec=DOCOMOMO;
 const taskEvidence=spec.tasks.map(x=>verifyRow(x,pages)), requirementEvidence=spec.requirements.map(x=>verifyRow(x,pages)), submissionEvidence=spec.submission.map(x=>verifyRow(x,pages));
 const evidence=[...taskEvidence,...requirementEvidence,...submissionEvidence];
 const deadlinePassed=+now>=Date.parse(spec.deadline);
 const candidates=portfolio?.schema==='evercraft.saban.scoped-portfolio-review.v1'&&portfolio.review_only===true?portfolio.candidates??[]:[];
 const offer=candidates.filter(x=>x.source==='machine_offer'&&x.key==='website-launch-service-v1');
 const capability=offer.length===1?offer[0].key:null;
 // Costs must be explicitly entered by an operator as a scenario, not inferred
 // from a catalog price or the buyer's budget. Integer cents avoid float drift.
 let economics=null;
 if(costs!==null){
  if(!Number.isSafeInteger(costs?.hourly_cost_cents)||costs.hourly_cost_cents<1||costs.hourly_cost_cents>100000||!costs.tasks||Object.keys(costs.tasks).length!==spec.tasks.length)throw Error('proposal_cost_input_hold');
  const details=spec.tasks.map(t=>{
   const q=costs.tasks[t.key];
   if(!Number.isSafeInteger(q?.hours)||q.hours<1||q.hours>10000||!Number.isSafeInteger(q.external_cost_cents)||q.external_cost_cents<0||q.external_cost_cents>100000000)throw Error('proposal_cost_input_hold');
   return {task:t.key,hours:q.hours,labor_cents:q.hours*costs.hourly_cost_cents,external_cents:q.external_cost_cents,total_cents:q.hours*costs.hourly_cost_cents+q.external_cost_cents};
  });
  const total=details.reduce((s,t)=>s+t.total_cents,0);
  const reserveBps=costs.reserve_bps??0;
  if(!Number.isSafeInteger(reserveBps)||reserveBps<0||reserveBps>10000)throw Error('proposal_cost_input_hold');
  const reserve=Math.ceil(total*reserveBps/10000),planning=total+reserve;
  economics={currency:'USD',assumptions_unverified:true,details,total_cost_cents:total,reserve_bps:reserveBps,reserve_cents:reserve,planning_cost_cents:planning,headroom_at_budget_min_cents:spec.budget.min*100-planning,headroom_at_budget_max_cents:spec.budget.max*100-planning,not_a_quote:true};
 }
 const gates=['current_amendments_and_eligibility','source_document_completeness_and_version','real_project_examples_or_permitted_references','named_staff_and_capacity','cms_and_migration_prototype','national_crm_access_and_integration_feasibility','accessibility_and_acceptance_plan','task_costs_and_payment_terms','interaction_ledger_and_exact_submission_review'];
 if(evidence.some(x=>x.anchor_check!=='present'))gates.unshift('missing_or_changed_document_anchor');
 if(!capability)gates.unshift('canonical_capability_unavailable');
 if(deadlinePassed)gates.unshift('submission_deadline_passed');
 return {schema:'evercraft.systemia.proposal-formation-review.v1',observed_at:now.toISOString(),buyer:spec.buyer,source_url:spec.source,announcement_url:spec.announcement,source_sha256:sourceSha,source_integrity:'local_bytes_only',deadline_at:spec.deadline,deadline_passed:deadlinePassed,deadline_requires_current_amendment_check:true,buyer_budget:spec.budget,
  tasks:spec.tasks.map((t,i)=>({key:t.key,buyer_window:t.window,source:taskEvidence[i],proposed_deliverable:t.deliverable,proposed_acceptance:t.acceptance,depends_on:t.depends_on,capability_hypothesis:capability,delivery_verified:false,fee_cents:null})),
  requirements:spec.requirements.map((t,i)=>({key:t.key,task:t.task,source:requirementEvidence[i],proposed_deliverable:t.deliverable,dependency:t.gate??null,delivery_verified:false})),
  submission:submissionEvidence.map(x=>({...x,status:'owner_review_required'})),economics,gates,counts:{tasks:spec.tasks.length,requirements:spec.requirements.length,submission_items:spec.submission.length,matched_anchors:evidence.filter(x=>x.anchor_check==='present').length,missing_anchors:evidence.filter(x=>x.anchor_check!=='present').length},state:'held_for_qualification_and_scope',review_only:true,bid_authorized:false,send_authority:false,checkout_authority:false,payment_verified:false,production_modified:false};
}
