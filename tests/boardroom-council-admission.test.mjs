import test from 'node:test';
import assert from 'node:assert/strict';
import {planCouncil,selectCouncilProviders,reviewCouncilEvidence} from '../systemia/boardroom/council-admission.mjs';
const registry=['openai','anthropic','xai','google'].map(id=>({id,kind:'model',vendor:id,model:'fixture-'+id,authority:'advisory_only',readiness:'verified',allowedClassifications:['public']}));
registry.push({id:'harbor',kind:'specialist',identity:'fixture-harbor',transport:'existing-authorized-channel',authority:'advisory_only',readiness:'verified',allowedClassifications:['public']});
const plan=planCouncil({topic:'commercial',classification:'public'},registry);
const adapters=registry.filter(x=>x.kind==='model').map(x=>({id:x.vendor,model:x.model,respond:async()=>({text:'fixture'})}));
const rows=adapters.slice(0,3).map(x=>({provider:x.id,model:x.model,text:'fixture'}));
const result={id:'fixture-round',independent:rows,critiques:rows,synthesis:rows[0]};
const harbor={participantId:'harbor',roundId:result.id,identity:'fixture-harbor',text:'fixture'};
test('commercial and publishing councils admit Harbor separately from models',()=>{
 assert.equal(plan.quorumPossible,true);assert.equal(plan.admitted.length,4);
 assert.deepEqual(selectCouncilProviders(plan,adapters).map(x=>x.id),['openai','anthropic','xai']);
 assert.equal(planCouncil({topic:'publishing',classification:'public'},registry).quorumPossible,false);
 assert.equal(planCouncil({topic:'commercial',classification:'private'},registry).admitted.length,0);
 assert.equal(planCouncil({topic:'research',classification:'public',requested:['unregistered']},registry).held[0].reason,'not_registered');
 assert.equal(planCouncil({topic:'commercial',classification:'public'},registry.map(x=>({...x,readiness:'unverified'}))).admitted.length,0);
});
test('specialist receipts never substitute for model quorum or authorize actions',()=>{
 const full=reviewCouncilEvidence(plan,result,[harbor],()=>true);
 assert.equal(full.status,'pending_founder_approval');assert.deepEqual(full.specialists,['harbor']);
 assert.equal(full.executionAuthority,false);assert.equal(full.publicationAuthority,false);
 assert.equal(reviewCouncilEvidence(plan,{...result,independent:rows.slice(0,2)},[harbor],()=>true).status,'held_insufficient_evidence');
 assert.equal(reviewCouncilEvidence(plan,{...result,critiques:rows.slice(0,2)}).status,'held_insufficient_evidence');
 assert.equal(reviewCouncilEvidence(plan,{...result,synthesis:null}).status,'held_insufficient_evidence');
 assert.deepEqual(reviewCouncilEvidence(plan,result,[harbor]).specialists,[]);
 assert.deepEqual(reviewCouncilEvidence(plan,result,[{...harbor,roundId:'other'}],()=>true).specialists,[]);
 assert.throws(()=>selectCouncilProviders(plan,adapters.filter(x=>x.id!=='xai')),/unavailable/);
});
