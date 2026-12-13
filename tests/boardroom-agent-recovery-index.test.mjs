import test from 'node:test';
import assert from 'node:assert/strict';
import {indexAgentRecovery} from '../systemia/boardroom/agent-recovery-index.mjs';
const archive=(schema,...rows)=>[{schema},...rows].map(x=>JSON.stringify(x)).join('\n');
const source={agent:'Fixture',app_id:'fixture-id',path:'.agents/.memory/IDENTITY.md',content:'Historical text, not authority'};
const work={...source,path:'conversations/fixture/report.md'};
const memory={agent:'Fixture',agent_id:'fixture-id',record:{id:'m1',content:'Historical memory'}};
const a=archive('evercraft.superagent-live-source-capture.v1',source);
const b=archive('evercraft.superagent-work-artifact-capture.v1',work);
const c=archive('evercraft.original-superagent-memory-capture.v1',memory);
test('identity scoped archive index deduplicates exact replay without exposing source text',()=>{
 const r=indexAgentRecovery([a,b,c,a]);assert.equal(r.distinctRecords,3);assert.deepEqual(r.agents,[{id:'fixture-id',name:'Fixture',sourceFiles:2,memoryRecords:1,identityFiles:1,workArtifacts:1}]);
 assert.equal(r.liveIdentityVerified,false);assert.equal(r.executionAuthority,false);assert.equal(r.credentialTransfer,false);assert.equal(r.authority,'historical_read_only');assert.doesNotMatch(JSON.stringify(r),/Historical text|Historical memory/);
});
test('archive conflicts, unknown schemas and traversal references fail closed',()=>{
 assert.throws(()=>indexAgentRecovery([a,archive('evercraft.superagent-live-source-capture.v1',{...source,content:'Changed'})]),/Conflicting/);
 assert.throws(()=>indexAgentRecovery([archive('untrusted-schema',source)]),/Unsupported/);
 assert.throws(()=>indexAgentRecovery([archive('evercraft.superagent-live-source-capture.v1',{...source,path:'../private'})]),/Unsafe/);
 assert.throws(()=>indexAgentRecovery([a,archive('evercraft.superagent-work-artifact-capture.v1',{...work,agent:'Other'})]),/name conflict/);
});
