import test from 'node:test';
import assert from 'node:assert/strict';
import {indexUniversityEvidence} from '../systemia/boardroom/university-evidence-index.mjs';
const row=(entity,record)=>({entity,record});
const archive=(...rows)=>[{schema:'evercraft.university-data-capture.v1'},...rows].map(x=>JSON.stringify(x)).join('\n');
const p=row('UniversityLearnerProfile',{id:'p',agent_app_id:'a',agent_principal_id:'principal',display_name:'Private name'});
const m=row('UniversityMissionRun',{id:'m',agent_app_id:'a',agent_principal_id:'principal'});
const t=row('UniversityMissionRun',{id:'t',agent_app_id:'a',agent_principal_id:'principal'});
const wrong=row('UniversityMissionRun',{id:'wrong',agent_app_id:'a',agent_principal_id:'different',display_name:'Private name'});
const e=row('UniversityMissionEvaluation',{id:'e',mission_run_id:'m',status:'feedback_ready'});
const c=row('UniversityCompetencyEvidence',{id:'c',baseline_mission_id:'m',retest_mission_id:'t',status:'revoked'});
test('historical linkage requires explicit app and principal match, preserves revoked evidence',()=>{
 const a=archive(p,m,t,wrong,e,c);const r=indexUniversityEvidence([a,a]);
 assert.equal(r.records,6);assert.equal(r.agents[0].missions,2);assert.equal(r.agents[0].evaluations,1);assert.equal(r.agents[0].competencies.revoked,1);assert.equal(r.unlinked.missions,1);
 assert.equal(r.currentCompetencyVerified,false);assert.equal(r.executionAuthority,false);assert.doesNotMatch(JSON.stringify(r),/Private name|principal/);
});
test('unlinked evidence and conflicts are not promoted',()=>{
 const r=indexUniversityEvidence([archive(p,m,{...c,record:{...c.record,retest_mission_id:'missing'}})]);
 assert.equal(r.unlinked.competencies,1);assert.equal(r.agents[0].competencies.revoked,0);
 assert.throws(()=>indexUniversityEvidence([archive(p,m),archive({...m,record:{...m.record,status:'changed'}})]),/Conflicting/);
 assert.throws(()=>indexUniversityEvidence([archive(p,{...p,record:{...p.record,id:'p2'}})]),/Ambiguous/);
});
