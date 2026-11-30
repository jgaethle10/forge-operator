// Public identifiers only. This module never reads or writes private applicant records.
export const DIRECTORY_IDS=Object.freeze(["product:ai-boardroom","product:buildflow","product:evercraft-containment","product:evercraft-network","product:evercraft-web","product:ibmi-rescue","product:legacy-rescue-lab","product:lineage","product:systemia-portfolio-sentinel","product:systemia-radar","product:systemia-website-audit","product:website-launch","product:career-command","product:coda-y-codigo","product:evercraft-circles","product:evercraft-rewards","product:opportunity-fabric","product:payflow","product:raven-nexus","product:systemia-decision-lab","product:systemia-remote-ops","product:systemia-university","product:talent-atlas","product:christmas-lights-usa","product:contractor-cloud","product:earthworks-autonomy","product:eps-estimate-engine","product:evercraft-property-services","product:findmypart","product:skyops-parking","product:systemia-atlas-freight","product:systemia-field-library","product:ascend","product:ecoledger","product:evercraft-cosmos-atlas","product:evercraft-global-health-atlas","product:evercraft-physics-atlas","product:evercraft-wildlife-atlas","product:evermaps","product:faie","product:global-energy-atlas","product:globalstat","product:infinite-classroom","product:towi-research","product:chronosport","product:eventwave","product:evercraft-clip","product:evercraft-fantasy-intelligence","product:everystage","product:fallen-sessions","product:forensic-record","product:forensiscope","product:game-fabric","product:little-red-book-export-qa","product:roasted","product:thoughtdrop","product:evercraft-home","product:evernest","product:evernest-atlas","product:seasonally","product:second-stitch","product:space-dudz","capability:agent-proving-mission-v1","capability:ai-capability-install-v1","capability:buildflow-entity-resolution-machine-v1","capability:buildflow-process-audit-machine-v1","capability:buildflow-procure-to-pay-shadow-v1","capability:buildflow-shadow-migration-machine-v1","capability:foundry-app-escape-audit-v1","capability:site-survive-rapid-audit-v1","capability:career-command-resume-job-fit-machine-v1","capability:talent-evidence-profile-machine-v1","capability:talent-proof-portal-v1","capability:condition-desk-field-ops-v1","capability:findmypart-paid-hunt-v1","capability:findmypart-part-passport-v1","capability:findmypart-repair-shop-desk-v1","capability:earthworks-site-autonomy-study-v1","capability:community-health-evidence-brief-v1","capability:datafoundry-data-gap-audit-machine-v1","capability:evermaps-evidence-projection-machine-v1","capability:faie-signal-brief-v1","capability:globalstat-country-intelligence-machine-v1","capability:large-document-corpus-review-v1","capability:forensiscope-evidence-review-v1","capability:eventwave-paid-promotion-v1"]);
export const PARTNER_ROLES=Object.freeze(["Sales or referrals","Business or distribution partner"]);
export const MAX_INTERESTS=12;
export function validateOpportunityContext(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||input.schema!=='evercraft.opportunity-interest.v1'||!PARTNER_ROLES.includes(input.role)||!Array.isArray(input.ids)||input.ids.length<1||input.ids.length>MAX_INTERESTS||input.ids.some(x=>typeof x!=='string'||!DIRECTORY_IDS.includes(x))||new Set(input.ids).size!==input.ids.length)return null;
 return {schema:'evercraft.opportunity-interest.v1',role:input.role,ids:[...input.ids].sort()};
}
export function makePartnerLink(ids,role){
 const context=validateOpportunityContext({schema:'evercraft.opportunity-interest.v1',ids,role});
 return context?'../partners/#interest='+encodeURIComponent(JSON.stringify(context)):null;
}
export function parsePartnerFragment(fragment){
 if(typeof fragment!=='string'||!fragment.startsWith('#interest=')||fragment.length>3000)return null;
 try{return validateOpportunityContext(JSON.parse(decodeURIComponent(fragment.slice(10))))}catch{return null}
}

// Self-directed exploration, not employment screening, hiring, or verified demand.
// Inputs are explicit visitor choices. No scoring, personal data, network or persistence.
export const PATH_GOALS=Object.freeze({paid_now:'Paid work soon',paid_later:'Steady work over time',learn:'Learn something new',partner:'Build or refer business',business:'Get help for my business',customer:'Find a product or service',support:'Contribute ideas or feedback',unsure:'Not sure yet'});
export const PATH_SKILLS=Object.freeze({field:'Hands-on work and repairs',logistics:'Warehouse and logistics',business:'People, sales and operations',technical:'Technology and engineering',creative:'Creative work and media',research:'Research, learning and community',unsure:'Not sure / willing to learn'});
export const PATH_TIME=Object.freeze({short:'A few hours',week:'Several hours a week',full:'Regular availability',unsure:'Not sure yet'});
export const PATH_MODE=Object.freeze({local:'In person',remote:'From home',either:'Either / flexible',unsure:'Not sure yet'});
export const PATH_RESOURCES=Object.freeze({phone:'Phone or internet',computer:'Computer',tools:'Tools or equipment',none:'No specific resources',unsure:'Not sure yet'});
const PRACTICE=Object.freeze({
 field:{area:'Property and repair operations',ids:['product:evercraft-property-services','product:findmypart'],task:'Optional practice: use a fictional yard cleanup to write a three-item checklist: what needs doing, what tools would be needed, and what safety questions to ask.',done:'Three clear checklist items; no site visit or actual work.'},
 logistics:{area:'Parts and inventory workflows',ids:['product:findmypart','product:systemia-atlas-freight'],task:'Optional practice: imagine a shipment of 10 identical parts with only 8 received. Write expected quantity, actual quantity, and one question to resolve the discrepancy.',done:'Expected 10, actual 8, difference 2, and a question; no real inventory or customer data.'},
 business:{area:'Customer and business operations',ids:['product:evercraft-rewards','product:evercraft-circles'],task:'Optional practice: a fictional shop has customers asking the same question. Write one helpful response and one question that clarifies the customer need.',done:'One short response and one clarification; no real outreach.'},
 technical:{area:'Software quality and workflow design',ids:['product:systemia-website-audit','product:systemia-portfolio-sentinel'],task:'Optional practice: imagine a test page with a broken button. Describe the expected result, observed result, and one way to reproduce it.',done:'Three brief facts about the fictional problem; no live systems or credentials.'},
 creative:{area:'Storytelling and media',ids:['product:evercraft-clip','product:eventwave'],task:'Optional practice: outline a fictional 15-second video in three beats: opening, benefit, ending.',done:'Three short beats; no client deliverable or publishing.'},
 research:{area:'Learning and evidence review',ids:['product:infinite-classroom','product:towi-research'],task:'Optional practice: choose a fictional research question and list one claim, one source type to check and one uncertainty.',done:'Three labeled items; no personal records or live investigation.'},
 unsure:{area:'General exploration',ids:['product:opportunity-fabric','product:career-command'],task:'Optional practice: list one thing you have done before, one thing you enjoy, and one thing you want to learn.',done:'Three short ideas, not a test or requirement.'}
});
export function buildExplorationPath(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['goal','skill','time','mode','resources'].includes(k)))return null;
 const {goal,skill,time,mode,resources}=input;
 if(!Object.hasOwn(PATH_GOALS,goal)||!Object.hasOwn(PATH_SKILLS,skill)||!Object.hasOwn(PATH_TIME,time)||!Object.hasOwn(PATH_MODE,mode)||!Object.hasOwn(PATH_RESOURCES,resources))return null;
 const p=PRACTICE[skill];
 let title=p.area,ids=p.ids,steps;
 if(goal==='paid_now'||goal==='paid_later'){
  title=goal==='paid_now'?'Start with a paid-work conversation':'Explore a steady work path';
  steps=[{title:'Tell us what works for you',task:'Share this plan with Evercraft for a human review of your interests and availability.',done:'You have requested a conversation; no work promised.'},{title:'Check a real opportunity',task:'Ask Evercraft to confirm whether an actual paid assignment exists, including scope, location, compensation, requirements and timing.',done:'A human confirms the details or tells you none are available.'},{title:'Agree before starting',task:'Only begin real work after you understand and accept the agreed terms and safety requirements.',done:'You can decline or ask for another path.'}];
 }else if(goal==='business'||goal==='customer'){
  title=goal==='business'?'Business resource conversation':'Find the right service';ids=goal==='business'?['product:buildflow','product:evercraft-rewards']:['product:opportunity-fabric'];
  steps=[{title:'Describe the problem',task:'Explain one thing you want to improve or solve in ordinary language.',done:'One clear problem, without sensitive records.'},{title:'Review options',task:'Ask Evercraft to confirm an appropriate available service or resource, and any cost.',done:'A human confirms what is actually available.'},{title:'Choose your next step',task:'Review scope and terms. Any outside introduction requires separate permission.',done:'You decide whether to proceed.'}];
 }else if(goal==='partner'){
  title='Explore a business partnership';
  steps=[{title:'Describe your strengths',task:'Tell Evercraft what you can contribute and the type of relationship you would like.',done:'A brief description, without contact lists.'},{title:'Review product and business fit',task:'Confirm a real offer, responsibilities and approved terms with Evercraft.',done:'A human reviews the possible fit.'},{title:'Agree before representing Evercraft',task:'No outreach, sales promises, fees or commitments until written approval.',done:'An approved agreement or a clear hold.'}];
 }else{
  title=goal==='learn'?'Learn by exploring '+p.area.toLowerCase():goal==='support'?'Contribute ideas and feedback':'Explore a starting point';
  steps=[{title:'Try a small practice exercise',task:p.task,done:p.done},{title:'Ask for feedback',task:'If you want, share your own notes with Evercraft and ask what to learn or explore next. Practice is optional, not a hiring requirement.',done:'You choose whether to share or try a different path.'},{title:'Review the next opportunity',task:'Discuss an available project or learning path with a human before any real assignment.',done:'A confirmed next step or an honest hold.'}];
 }
 return {title,area:p.area,ids:[...ids],goal,skill,time,mode,resources,steps,availabilityVerified:false,employmentDecision:false,externalReferralAuthorized:false};
}
export function makePathEmail(plan){
 const p=buildExplorationPath(plan&&{goal:plan.goal,skill:plan.skill,time:plan.time,mode:plan.mode,resources:plan.resources});
 if(!p)return null;
 return 'mailto:jessegaethle10@gmail.com?subject='+encodeURIComponent('Evercraft | Find my path')+'&body='+encodeURIComponent('Hello Evercraft,\n\nI would like to discuss this suggested path.\nGoal: '+PATH_GOALS[p.goal]+'\nStrength: '+PATH_SKILLS[p.skill]+'\nAvailability: '+PATH_TIME[p.time]+'\nWork setting: '+PATH_MODE[p.mode]+'\nResources: '+PATH_RESOURCES[p.resources]+'\nSuggested path: '+p.title+'\n\nPlease confirm whether a real opportunity or next step is available. I have not authorized an external referral.');
}
