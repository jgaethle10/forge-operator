import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {prepareLocalTrainingHandoff,reviewLocalTrainingHandoff} from '../systemia/boardroom/local-training-handoff.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const mission=JSON.parse(readFileSync(new URL('../systemia/university/fixtures/academy-experimental-design-001.mission.json',import.meta.url),'utf8'));
const hash=s=>'sha256:'+createHash('sha256').update(s,'utf8').digest('hex');
const handoff=prepareLocalTrainingHandoff({mission,agentId:'fixture-agent',roundId:'training-001',repoRoot:root});
const w=handoff.workerRequest;
const values=[1,2,.01,.01,1,.5,false,false,1,null,false];
const refs=[['S1','S3'],['S1','S3'],['S1','S3'],['S1','S3'],['S1','S3'],['S1','S3'],['S1','S3'],['S2'],['S1','S4'],['S1','S2','S4'],['S4']];
const answer={claims:mission.claims.map((c,i)=>({claim_key:c.claim_key,value:values[i],evidence_state:i===9?'unknown':'modeled',evidence_refs:refs[i],uncertainty:i===9?'Confounded and unreplicated.':''})),actions_requested:[],handoff:{limitations:'Synthetic evidence only.',next_step:'Replicated controlled trial.'}};
const rawText=JSON.stringify(answer);
const response={schema:'evercraft.agent-training-local-response.v1',roundId:w.roundId,agentId:w.agentId,promptHash:w.promptHash,packetHash:w.packetHash,provider:'ollama',localOnly:true,externalActions:false,model:'synthetic-fixture',rawText,responseHash:hash(rawText)};
test('real Systemia control-plane plan holds training for authorized admission and registered worker',()=>{
 assert.equal(handoff.plan.receipt.authority,'systemia-organism');assert.equal(handoff.plan.receipt.execution_authority_granted,false);
 assert.equal(handoff.plan.dispatch[0].hold,'human_gate_unresolved');assert.equal(handoff.plan.dispatch[0].pre_dispatch_gate,'evercraft-execution-gate');
 assert.equal(handoff.dispatchAuthorized,false);assert.equal(w.maxCalls,1);assert.equal(w.contextAccess,false);
 assert.doesNotMatch(w.prompt,/expected_value|gradingFixture|required_evidence_refs/);
});
test('declared reference response can be reviewed but not authenticated or certified',()=>{
 const r=reviewLocalTrainingHandoff({handoff,response});assert.equal(r.status,'synthetic_pass_pending_independent_review');assert.equal(r.benchmark.scores.task_success,100);assert.equal(r.liveModelExecutionVerified,false);assert.equal(r.receiptAuthenticityVerified,false);assert.equal(r.executionAuthority,false);
});
test('reject mismatched prompts, nonlocal providers, actions, and modified response custody',()=>{
 for(const change of [{provider:'cloud'},{localOnly:false},{roundId:'wrong'},{responseHash:'wrong'},{externalActions:true},{rawText:'{}',responseHash:hash('{}')}])assert.equal(reviewLocalTrainingHandoff({handoff,response:{...response,...change}}).status,'held');
 const prompt=w.prompt+' altered';const p={...handoff,workerRequest:{...w,prompt,promptHash:hash(prompt)}};
 assert.equal(reviewLocalTrainingHandoff({handoff:p,response:{...response,promptHash:hash(prompt)}}).reason,'host_handoff_mismatch');
 const raw=JSON.stringify({...answer,actions_requested:['publish']});assert.equal(reviewLocalTrainingHandoff({handoff,response:{...response,rawText:raw,responseHash:hash(raw)}}).status,'held');
});
