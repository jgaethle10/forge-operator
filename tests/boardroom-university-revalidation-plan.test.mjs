import test from 'node:test';
import assert from 'node:assert/strict';
import {planUniversityRevalidation} from '../systemia/boardroom/university-revalidation-plan.mjs';
const row=(entity,record)=>({entity,record});
const archive=(...rows)=>[{schema:'evercraft.university-data-capture.v1'},...rows].map(x=>JSON.stringify(x)).join('\n');
const profile=row('UniversityLearnerProfile',{id:'p',agent_app_id:'a',agent_principal_id:'private-principal'});
const mission=row('UniversityMissionRun',{id:'m',agent_app_id:'a',agent_principal_id:'private-principal'});
const retest=row('UniversityMissionRun',{...mission.record,id:'r',parent_mission_id:'m'});
const evaluation=row('UniversityMissionEvaluation',{id:'e',mission_run_id:'m',retest_required:true,evidence_integrity:'insufficient',reasoning_quality:'partial',role_adherence:'sufficient',uncertainty_handling:'sufficient',feedback:'private feedback'});
const revoked=row('UniversityCompetencyEvidence',{id:'c',baseline_mission_id:'m',retest_mission_id:'r',status:'revoked'});
test('plans preserve deficiencies and revocation, link actual retests, grant no authority',()=>{
 const a=archive(profile,mission,retest,evaluation,revoked);const p=planUniversityRevalidation([a,a]);const x=p.agents[0];
 assert.equal(p.sourceRecordCount,5);assert.equal(x.retestPairs,1);assert.equal(x.retestsRequested,1);
 assert.deepEqual(x.focus,['evidence_integrity','reasoning_quality','role_adherence']);assert.equal(x.priority,'revocation_review');
 assert.equal(p.dispatchAuthorized,false);assert.equal(p.currentCompetencyVerified,false);assert.equal(x.status,'proposed_only');assert.doesNotMatch(JSON.stringify(p),/private-principal|private feedback/);
});
test('unlinked and sample evidence cannot manufacture a training relationship',()=>{
 const wrong=row('UniversityMissionRun',{id:'wrong',agent_app_id:'a',agent_principal_id:'other'});
 const sample=row('UniversityMissionEvaluation',{...evaluation.record,id:'sample',is_sample:true});
 const c=row('UniversityCompetencyEvidence',{...revoked.record,retest_mission_id:'wrong'});
 const p=planUniversityRevalidation([archive(profile,mission,wrong,sample,c)]);
 assert.equal(p.unresolved.missions,1);assert.equal(p.unresolved.competencies,1);assert.equal(p.agents[0].evaluations,0);assert.equal(p.agents[0].revoked,0);assert.equal(p.agents[0].priority,'baseline_review');
 assert.throws(()=>planUniversityRevalidation([archive(profile),archive({...profile,record:{...profile.record,agent_principal_id:'changed'}})]),/Conflicting/);
});
