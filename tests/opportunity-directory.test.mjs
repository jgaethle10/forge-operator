import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DIRECTORY_IDS,validateOpportunityContext,makePartnerLink,parsePartnerFragment} from '../public/opportunity-directory/interest-context.mjs';
import {validatePartnerApplication} from '../systemia/mcp/partners-public-inquiry.mjs';
const load=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const good={schema:'evercraft.opportunity-interest.v1',role:'Sales or referrals',ids:['product:findmypart']};
const base={name:'Synthetic Tester',email:'test@example.invalid',audience:'Repair shops & trades',region:'US',profile:'',request_id:'5a461bcd-51d5-4db3-9dc8-5bb8f48176de',consent:true};
test('directory and allowlist match, no held or investment entries',()=>{
 const rows=JSON.parse(load('public/opportunity-directory/index.html').match(/const rows=(.*);\nconst SKILLS=/)[1]);
 assert.equal(rows.length,86); assert.deepEqual(rows.map(x=>x.id),DIRECTORY_IDS);
 assert.equal(new Set(DIRECTORY_IDS).size,86);assert.equal(new Set(rows.map(x=>x.name)).size,86);
 assert.ok(!DIRECTORY_IDS.some(id=>/aliev|rivet|income-war-map|deck-capital-fit|daytrade/i.test(id)));
});
test('selection handoff round trip uses fragment and public ids only',()=>{const link=makePartnerLink(good.ids,good.role);assert.ok(link.startsWith('../partners/#interest='));assert.deepEqual(parsePartnerFragment(link.slice(link.indexOf('#'))),good);});
test('reject unknown ids, invalid roles, duplicate ids, oversized and malformed selections',()=>{
 for(const value of [{...good,ids:['secret:private']},{...good,role:'Potential customer'},{...good,ids:[good.ids[0],good.ids[0]]},{...good,ids:DIRECTORY_IDS.slice(0,13)},{...good,ids:[]},null])assert.equal(validateOpportunityContext(value),null);
 assert.equal(parsePartnerFragment('#interest=%ZZ'),null);assert.equal(makePartnerLink(good.ids,'Potential customer'),null);
});
test('existing intake validates and preserves optional context and legacy payloads',()=>{
 assert.deepEqual(validatePartnerApplication({...base,opportunity_context:good}).value.opportunity_context,good);
 assert.ok(!('opportunity_context' in validatePartnerApplication(base).value));
 assert.equal(validatePartnerApplication({...base,opportunity_context:{...good,ids:['secret:private']}}).error,'invalid_opportunity_context');
 assert.equal(validatePartnerApplication({...base,opportunity_context:good,consent:false}).error,'consent_required');
});
test('client fails closed unless context support and receipt are confirmed',()=>{const app=load('public/partners/app.mjs');assert.match(app,/data\.opportunity_context_v1===true/);assert.match(app,/data\.opportunity_context_recorded!==true/);assert.match(app,/Directory interests:/);assert.match(app,/form\.reportValidity\(\)/);});
test('server compares context on both replay paths and keeps alert reference-only',()=>{const backend=load('systemia/mcp/partners-public-inquiry.mjs');assert.match(backend,/JSON\.stringify\(prior\.opportunity_context\)!==JSON\.stringify\(checked\.value\.opportunity_context\)/);assert.match(backend,/JSON\.stringify\(prior\.opportunity_context\)===JSON\.stringify\(checked\.value\.opportunity_context\)/);assert.match(backend,/contains_customer_pii:false/);});

test('skills are public, explicitly mapped and do not invent vacancies',()=>{const html=load('public/opportunity-directory/index.html');const skills=JSON.parse(html.match(/const SKILLS=(.*);\nconst sectorColors/)[1]);assert.equal(skills.length,6);for(const sk of skills)for(const id of sk.ids)assert.ok(DIRECTORY_IDS.some(x=>x.split(':')[1]===id),id);assert.match(html,/not current vacancies/);assert.match(html,/Paid work inquiry/);assert.match(html,/Help me find my fit/);});

test('participation examples are restricted to public entries and inquiry is user-controlled',()=>{const html=load('public/opportunity-directory/index.html');const details=JSON.parse(html.match(/const ACTIVITIES=(.*);\nfunction fitsSkill/)[1]);assert.ok(Object.keys(details).length>=15);for(const id of Object.keys(details))assert.ok(DIRECTORY_IDS.includes(id),id);assert.match(html,/maxlength="500"/);assert.match(html,/Nothing is sent automatically/);assert.match(html,/found\.slice\(0,visibleLimit\)/);assert.match(load('public/partners/index.html'),/\.\.\/opportunity-directory\//);});

test('business resource inquiry is owner-addressed, limited and not referral consent',()=>{const html=load('public/opportunity-directory/index.html');assert.match(html,/Running a business or building a team/);assert.match(html,/I have not authorized a third-party introduction/);assert.match(html,/No provider is assigned/);assert.match(html,/function businessDraft/);assert.match(html,/Object\.hasOwn\(BUSINESS_NEEDS,need\)/);assert.doesNotMatch(html,/BBSI|approved provider/i);});

import {PATH_GOALS,PATH_SKILLS,PATH_TIME,PATH_MODE,PATH_RESOURCES,buildExplorationPath,makePathEmail} from '../public/opportunity-directory/interest-context.mjs';
test('self-directed path supports all goals and skill choices without employment or referral decisions',()=>{
 for(const goal of Object.keys(PATH_GOALS))for(const skill of Object.keys(PATH_SKILLS))for(const time of Object.keys(PATH_TIME))for(const mode of Object.keys(PATH_MODE))for(const resources of Object.keys(PATH_RESOURCES)){
 const p=buildExplorationPath({goal,skill,time,mode,resources});assert.equal(p.steps.length,3);assert.ok(p.ids.every(id=>DIRECTORY_IDS.includes(id)));assert.equal(p.availabilityVerified,false);assert.equal(p.employmentDecision,false);assert.equal(p.externalReferralAuthorized,false);
 if(goal.startsWith('paid_'))assert.doesNotMatch(JSON.stringify(p.steps),/practice exercise|unpaid/i);
 }
});
test('path inquiry rejects personal fields and invalid choices; email is explicit and owner-addressed',()=>{
 const base={goal:'paid_now',skill:'logistics',time:'short',mode:'local',resources:'none'};
 assert.equal(buildExplorationPath({...base,email:'test@example.invalid'}),null);assert.equal(buildExplorationPath({...base,goal:'unknown'}),null);
 const p=buildExplorationPath(base);assert.match(p.steps[1].task,/actual paid assignment/);const link=decodeURIComponent(makePathEmail(p));assert.match(link,/^mailto:jessegaethle10@gmail.com/);assert.match(link,/not authorized an external referral/);
 const practice=buildExplorationPath({...base,goal:'learn'});assert.match(practice.steps[0].task,/fictional|imagine/i);assert.match(practice.steps[0].done,/difference 2/);
});

import {PATH_REGIONS,PATH_RESOURCES_DIRECTORY,getIndependentResources,formatPortablePath} from '../public/opportunity-directory/interest-context.mjs';
test('independent paths work without Evercraft membership, with explicit regional resource scope',()=>{
 const base={goal:'school',skill:'unsure',time:'unsure',mode:'unsure',resources:'none'};
 const p=buildExplorationPath({...base,region:'yakima'});
 assert.equal(p.ids.length,0);assert.ok(p.independentResources.some(r=>r.id==='yvc'));assert.ok(p.independentResources.some(r=>r.id==='aid-us'));
 assert.ok(!getIndependentResources('school','wa').some(r=>r.region==='yakima'));
 assert.equal(getIndependentResources('school','other').length,0);assert.equal(getIndependentResources('school','unsure').length,0);
 for(const goal of ['school','trades','outside_job','stability'])for(const region of Object.keys(PATH_REGIONS)){const path=buildExplorationPath({...base,goal,region});assert.equal(path.steps.length,3);assert.equal(path.employmentDecision,false);assert.equal(path.ids.length,0);assert.match(formatPortablePath(path),/do not need to contact Evercraft/);}
 assert.equal(buildExplorationPath({...base,region:'unknown'}),null);
 for(const r of PATH_RESOURCES_DIRECTORY){assert.equal(new URL(r.url).protocol,'https:');assert.equal(r.checked,'2026-11-30');}
});

import {skyTime,coarseSkyPoint,skyRegion,interpretSkyObservation} from '../public/opportunity-directory/interest-context.mjs';
test('meadow uses approximate coordinates and explicit resource regions',()=>{
 assert.equal(coarseSkyPoint(46.6021,-120.5059),'46.6,-120.5');assert.equal(coarseSkyPoint(100,0),null);assert.equal(skyTime(23),'night');
 const point=(city,state)=>({properties:{relativeLocation:{properties:{city,state}}}});
 assert.deepEqual(skyRegion(point('Yakima','WA')),{region:'yakima',label:'Yakima, WA'});assert.equal(skyRegion(point('Seattle','WA')).region,'wa');assert.equal(skyRegion(point('Boise','ID')).region,'us');assert.equal(skyRegion({}),null);
 const now=Date.parse('2026-11-30T21:00:00Z'),obs=description=>({properties:{timestamp:'2026-11-30T20:00:00Z',textDescription:description}});
 for(const [name,kind] of [['Light Rain','rain'],['Snow','snow'],['Fair','clear'],['Partly Cloudy','partly'],['Fog','fog'],['Overcast','cloudy']])assert.equal(interpretSkyObservation(obs(name),now).condition,kind);
 assert.equal(interpretSkyObservation(obs('Fair'),now+4*3600000),null);
});

test('shareable landing has honest metadata and optional guided questions',()=>{const html=load('public/opportunity-directory/index.html');assert.match(html,/property="og:title"/);assert.match(html,/No account required/);assert.match(html,/What would make your life better right now/);assert.match(html,/id="path-progress"/);assert.match(html,/id="path-answers"/);assert.match(html,/id="directory-extra"/);assert.match(html,/noindex,nofollow/);});

import {pathQuestionKeys} from '../public/opportunity-directory/interest-context.mjs';
test('one-tap journey asks only relevant questions',()=>{
 assert.deepEqual(pathQuestionKeys(''),['goal']);
 assert.deepEqual(pathQuestionKeys('school'),['goal','region']);
 assert.deepEqual(pathQuestionKeys('outside_job'),['goal','region']);
 assert.deepEqual(pathQuestionKeys('paid_now'),['goal','skill','mode','region']);
 assert.deepEqual(pathQuestionKeys('learn'),['goal','skill','region']);
 for(const goal of Object.keys(PATH_GOALS))assert.ok(pathQuestionKeys(goal).length<=4);
});