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
export const PATH_GOALS=Object.freeze({paid_now:'Paid work soon',paid_later:'Steady work over time',outside_job:'Find a job anywhere',school:'Go to school or earn a credential',trades:'Learn a trade or apprenticeship',stability:'Get help removing barriers to work',learn:'Learn something new',partner:'Build or refer business',business:'Get help for my business',customer:'Find a product or service',support:'Contribute ideas or feedback',unsure:'Not sure yet'});
export const PATH_SKILLS=Object.freeze({field:'Hands-on work and repairs',logistics:'Warehouse and logistics',business:'People, sales and operations',technical:'Technology and engineering',creative:'Creative work and media',research:'Research, learning and community',unsure:'Not sure / willing to learn'});
export const PATH_TIME=Object.freeze({short:'A few hours',week:'Several hours a week',full:'Regular availability',unsure:'Not sure yet'});
export const PATH_MODE=Object.freeze({local:'In person',remote:'From home',either:'Either / flexible',unsure:'Not sure yet'});
export const PATH_RESOURCES=Object.freeze({phone:'Phone or internet',computer:'Computer',tools:'Tools or equipment',none:'No specific resources',unsure:'Not sure yet'});
export const PATH_REGIONS=Object.freeze({unsure:'Prefer not to say / not sure',yakima:'Yakima area, Washington, USA',wa:'Elsewhere in Washington, USA',us:'Elsewhere in the United States',other:'Outside the United States'});
// Official public information pages checked 2026-11-30. Not partner listings,
// guaranteed eligibility or evidence of a current job or funded seat.
export const PATH_RESOURCES_DIRECTORY=Object.freeze([{"id":"career-us","name":"CareerOneStop / U.S. Department of Labor","url":"https://www.dol.gov/agencies/eta/job-seekers","region":"us","goals":["paid_now","paid_later","outside_job","learn","school","trades","unsure"],"action":"Open the career and job-search resources, choose your location, and find local employment or training help."},{"id":"apprentice-us","name":"Apprenticeship.gov","url":"https://www.apprenticeship.gov/apprenticeship-job-finder","region":"us","goals":["trades","paid_later","school"],"action":"Search by occupation and location; check each sponsor's requirements, paid status and application instructions."},{"id":"aid-us","name":"Federal Student Aid","url":"https://studentaid.gov/articles/fafsa-student-steps/","region":"us","goals":["school","trades"],"action":"Read the official application steps and ask the school about eligibility, grants and total costs before borrowing."},{"id":"support-us","name":"211 community resources","url":"https://211.org/get-help-0","region":"us","goals":["stability","paid_now","unsure"],"action":"Find local assistance for basic needs or ask about services that could make work or training possible."},{"id":"worksource-wa","name":"Washington WorkSource","url":"https://esd.wa.gov/jobs-and-training/find-job/job-seekers-get-help-worksource","region":"wa","goals":["paid_now","paid_later","outside_job","learn","trades","school","unsure"],"action":"Find your nearest center and ask about current jobs, career counseling and training support."},{"id":"bridge-wa","name":"Washington Career Bridge","url":"https://wtb.wa.gov/career-resources/","region":"wa","goals":["school","trades","learn","paid_later","unsure"],"action":"Compare training programs and ask about eligibility for available funding."},{"id":"apprentice-wa","name":"Washington Labor & Industries","url":"https://www.lni.wa.gov/licensing-permits/apprenticeship/become-apprentice/","region":"wa","goals":["trades"],"action":"Read how to enter registered apprenticeship and check programs in your area."},{"id":"yvc","name":"Yakima Valley College workforce education","url":"https://www.yvcc.edu/academics/workforce-education","region":"yakima","goals":["school","trades","learn"],"action":"Explore certificates and degrees; ask about admissions, scheduling, retraining support and total cost."},{"id":"perry","name":"Perry Technical Institute Yakima programs","url":"https://www.perrytech.edu/programs/yakima/","region":"yakima","goals":["school","trades","learn"],"action":"Compare technical programs, prerequisites, dates, tuition and available aid directly with the school."}].map(r=>Object.freeze({...r,goals:Object.freeze(r.goals),checked:'2026-11-30'})));
export function getIndependentResources(goal,region='unsure'){
 if(!Object.hasOwn(PATH_GOALS,goal)||!Object.hasOwn(PATH_REGIONS,region))return [];
 const levels=region==='yakima'?['yakima','wa','us']:region==='wa'?['wa','us']:region==='us'?['us']:[];
 return PATH_RESOURCES_DIRECTORY.filter(r=>levels.includes(r.region)&&r.goals.includes(goal)).sort((a,b)=>levels.indexOf(a.region)-levels.indexOf(b.region));
}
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
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['goal','skill','time','mode','resources','region'].includes(k)))return null;
 const {goal,skill,time,mode,resources,region='unsure'}=input;
 if(!Object.hasOwn(PATH_GOALS,goal)||!Object.hasOwn(PATH_SKILLS,skill)||!Object.hasOwn(PATH_TIME,time)||!Object.hasOwn(PATH_MODE,mode)||!Object.hasOwn(PATH_RESOURCES,resources)||!Object.hasOwn(PATH_REGIONS,region))return null;
 const p=PRACTICE[skill];
 let title=p.area,ids=p.ids,steps;
 if(goal==='paid_now'||goal==='paid_later'){
  title=goal==='paid_now'?'Start with a paid-work conversation':'Explore a steady work path';
  steps=[{title:'Tell us what works for you',task:'Share this plan with Evercraft for a human review of your interests and availability.',done:'You have requested a conversation; no work promised.'},{title:'Check a real opportunity',task:'Ask Evercraft to confirm whether an actual paid assignment exists, including scope, location, compensation, requirements and timing.',done:'A human confirms the details or tells you none are available.'},{title:'Agree before starting',task:'Only begin real work after you understand and accept the agreed terms and safety requirements.',done:'You can decline or ask for another path.'}];
 }else if(['outside_job','school','trades','stability'].includes(goal)){
  ids=[];title={outside_job:'Find your next job',school:'Explore school and credentials',trades:'Explore a trade or apprenticeship',stability:'Make the next step possible'}[goal];
  const descriptions={
   outside_job:['Choose a realistic job target','Write down two job titles you could apply for and your preferred work setting.','Two titles and one preferred setting.','Search and ask for support','Use an official employment resource below or your local public employment office. Check the actual employer posting, pay and requirements.','One genuine listing or a career-center contact.','Take one action','Apply directly or ask the employment office for help with your application.','An application or a request for help; no job guaranteed.'],
   school:['Choose what you want to learn','Pick a subject, credential or occupation you want to explore.','One subject or credential.','Compare programs and funding','Use the resources below or your local education authority. Compare accreditation, cost, schedule, entry requirements and available grants.','One or two options with questions answered.','Talk to admissions','Ask a school or counselor about next steps, costs and alternatives before enrolling.','A clear application plan or a different option.'],
   trades:['Choose a trade to explore','Pick a hands-on occupation and consider whether paid apprenticeship or classroom training suits you.','One occupation to research.','Find a legitimate program','Use an official apprenticeship or training directory. Check sponsor, wages if applicable, cost, dates and requirements.','One verified program contact.','Ask about entry','Contact the sponsor directly for application steps and safety requirements.','A next step or another program to explore.'],
   stability:['Choose one barrier','Privately identify the biggest practical obstacle to work or training. You do not need to tell us what it is.','One issue to tackle first.','Find support','Use local public or nonprofit resource directories. Ask which services are available and how eligibility works.','One resource to contact.','Take the next manageable step','Contact the resource directly if you choose, or return and try a different path.','A request for support or a new plan.']
  };const x=descriptions[goal];steps=[0,3,6].map(i=>({title:x[i],task:x[i+1],done:x[i+2]}));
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
 return {title,area:p.area,ids:[...ids],goal,skill,time,mode,resources,region,steps,independentResources:getIndependentResources(goal,region),availabilityVerified:false,employmentDecision:false,externalReferralAuthorized:false};
}
export function makePathEmail(plan){
 const p=buildExplorationPath(plan&&{goal:plan.goal,skill:plan.skill,time:plan.time,mode:plan.mode,resources:plan.resources,region:plan.region??'unsure'});
 if(!p)return null;
 return 'mailto:jessegaethle10@gmail.com?subject='+encodeURIComponent('Evercraft | Find my path')+'&body='+encodeURIComponent('Hello Evercraft,\n\nI would like to discuss this suggested path.\nGoal: '+PATH_GOALS[p.goal]+'\nStrength: '+PATH_SKILLS[p.skill]+'\nAvailability: '+PATH_TIME[p.time]+'\nWork setting: '+PATH_MODE[p.mode]+'\nResources: '+PATH_RESOURCES[p.resources]+'\nSuggested path: '+p.title+'\n\nPlease confirm whether a real opportunity or next step is available. I have not authorized an external referral.');
}

export function formatPortablePath(plan){
 const p=buildExplorationPath(plan&&{goal:plan.goal,skill:plan.skill,time:plan.time,mode:plan.mode,resources:plan.resources,region:plan.region??'unsure'});
 if(!p)return null;
 return ['Evercraft | My next step',p.title,'Goal: '+PATH_GOALS[p.goal],...p.steps.map((s,i)=>(i+1)+'. '+s.title+'\n'+s.task+'\nDone when: '+s.done),'Independent resources (check current availability and terms):',...p.independentResources.map(r=>r.name+'\n'+r.url+'\n'+r.action),'If no local resource is shown, consult your local public employment or education office. You do not need to contact Evercraft. No job, admission, funding or referral is guaranteed.'].join('\n\n');
}

export function skyTime(hour){return Number.isFinite(hour)?hour<5||hour>=21?'night':hour<8?'dawn':hour>=17?'dusk':'day':'day';}
export function coarseSkyPoint(lat,lon){return typeof lat==='number'&&typeof lon==='number'&&Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180?lat.toFixed(1)+','+lon.toFixed(1):null;}
export function skyRegion(point){
 const p=point?.properties?.relativeLocation?.properties;
 const state=p?.state,city=p?.city;
 if(!/^[A-Z]{2}$/.test(state||'')||typeof city!=='string'||!city.trim()||city.length>100)return null;
 return {region:state==='WA'?(city.trim().toLowerCase()==='yakima'?'yakima':'wa'):'us',label:city.trim()+', '+state};
}
export function interpretSkyObservation(observation,now=Date.now()){
 const p=observation?.properties,t=Date.parse(p?.timestamp||'');
 if(!Number.isFinite(t)||!Number.isFinite(now)||t>now+600000||now-t>10800000||typeof p?.textDescription!=='string'||!p.textDescription.trim())return null;
 const description=p.textDescription.trim().slice(0,100),s=description.toLowerCase();
 const condition=/snow|sleet|ice pellet/.test(s)?'snow':/rain|drizzle|shower|thunder/.test(s)?'rain':/fog|mist|haze|smoke/.test(s)?'fog':/partly|few|scattered/.test(s)?'partly':/clear|fair|sunny/.test(s)&&! /mostly|cloud/.test(s)?'clear':'cloudy';
 return {condition,description,timestamp:new Date(t).toISOString()};
}

export function pathQuestionKeys(goal){
 if(!Object.hasOwn(PATH_GOALS,goal))return ['goal'];
 if(['school','trades','outside_job','stability'].includes(goal))return ['goal','region'];
 if(['business','customer'].includes(goal))return ['goal','region'];
 if(['paid_now','paid_later'].includes(goal))return ['goal','skill','mode','region'];
 return ['goal','skill','region'];
}
