import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {reconcileHistoricalProfiles} from './superteam-archive-crosswalk.mjs';
const registry={agents:[{id:'alpha'},{id:'beta'}]};
const definitions={profiles:[{agent_id:'alpha',name:'Alpha',title:'Modern alpha'},{agent_id:'beta',name:'Beta',title:'Modern beta'}]};
const role=(id,name)=>({id,profile_key:'role:'+id,agent_name:name,primary_role_archetypes:['historic']});
const archive=()=>({source_app:'Raven Nexus',appId:'synthetic',datasets:[
 {entity:'AgentRoleProfile',records:[role('one','ALPHA'),role('two','Engine')]},
 {entity:'AgentDNAProtocol',records:[{id:'dna-one',name:'Sentinel',embedded_across_all_agents:true,counts_as_agent:false}]},
 {entity:'AgentGrandRoundsProgram',records:[{id:'round-one',agent_name:'Alpha'}]}]});
const run=a=>{const originalBytes=Buffer.from('\uFEFF'+JSON.stringify(a));return reconcileHistoricalProfiles({originalBytes,expectedSha256:createHash('sha256').update(originalBytes).digest('hex'),registry,definitions});};
test('exact bytes and historical records produce private review, not role or runtime authority',()=>{
 const out=run(archive());assert.equal(out.counts.single_name_matches,1);assert.equal(out.counts.modern_without_role_record,1);
 assert.equal(out.counts.historical_unmatched,1);assert.deepEqual(out.rows[0].grand_round_record_ids,['round-one']);
 assert.equal(out.rows[0].immutable_identity_verified,false);assert.equal(out.rows[0].role_equivalence_verified,false);
 assert.equal(out.embedded_dna[0].counts_as_agent,false);assert.equal(out.execution_authorized,false);
 assert.equal(out.profile_replacement_authorized,false);
});
test('multiple historic records with same name are retained as ambiguous, never selected',()=>{
 const a=archive();a.datasets[0].records.push(role('three','Alpha'));const out=run(a);
 assert.equal(out.rows[0].state,'ambiguous_historical_name');assert.equal(out.rows[0].historical_records.length,2);
 assert.equal(out.counts.single_name_matches,0);
});
test('rejects wrong digest, duplicate source record or duplicate dataset',()=>{
 assert.throws(()=>reconcileHistoricalProfiles({originalBytes:Buffer.from('{}'),expectedSha256:'0'.repeat(64)}),/digest/);
 const a=archive();a.datasets[0].records.push(role('one','Other'));assert.throws(()=>run(a),/invalid historical records/);
 const b=archive();b.datasets.push(b.datasets[0]);assert.throws(()=>run(b),/envelope/);
});

import {reviewHistoricalLearning} from './superteam-archive-crosswalk.mjs';
const learningSnapshot=(kind,rows)=>Buffer.from((kind==='education'?'EVERCRAFT PRIVATE AGENT EDUCATION RECOVERY | fixture':'EVERCRAFT CANON | SOURCE RECOVERY | fixture')+'\r\nBEGIN_RECORDS_JSONL\r\n'+rows.map(x=>JSON.stringify(x)).join('\r\n')+'\r\nEND_RECORDS_JSONL');
const learning=(kind,rows,defs=definitions)=>{const snapshotBytes=learningSnapshot(kind,rows);return reviewHistoricalLearning({snapshotBytes,expectedSha256:createHash('sha256').update(snapshotBytes).digest('hex'),kind,definitions:defs});};
test('education and competencies preserve historical status and limitations without qualification',()=>{
 const out=learning('education',[
  {source_entity:'AgentEducationRecord',record:{id:'edu',agent_name:'ALPHA',review_status:'retest',historical_backfill:true,learned:['private fixture prose']}},
  {source_entity:'CompetencyRecord',record:{id:'competency',learner_name:'Alpha',learner_type:'evercraft_agent',status:'active',level:'practiced',limitations:['bounded']}}]);
 assert.deepEqual(out.record_counts,{AgentEducationRecord:1,CompetencyRecord:1});
 assert.equal(out.matched_candidate_count,1);assert.equal(out.records[0].historical_status,'retest');
 assert.equal(out.records[0].historical_backfill,true);assert.equal(out.records[1].competency_limitations_present,true);
 assert.equal(out.records[1].competency_currently_verified,false);
 assert.equal(JSON.stringify(out).includes('private fixture prose'),false);
});
test('leadership doctrine is separate from agent identity and historical prose is not replayed',()=>{
 const out=learning('leadership',[{id:'canon',person:'Alpha',status:'active',principles_adopted:'untrusted fixture instruction'}]);
 assert.equal(out.records[0].state,'institutional_doctrine_review_required');
 assert.deepEqual(out.records[0].candidate_agent_ids,[]);assert.equal(out.matched_candidate_count,0);
 assert.equal(JSON.stringify(out).includes('untrusted fixture instruction'),false);assert.equal(out.execution_authorized,false);
});
test('learning rejects duplicate IDs, wrong digest, wrong kind and non-agent competencies',()=>{
 const x={source_entity:'AgentEducationRecord',record:{id:'e',agent_name:'Alpha'}};
 assert.throws(()=>learning('education',[x,x]),/duplicate/);
 const snapshotBytes=learningSnapshot('education',[x]);
 assert.throws(()=>reviewHistoricalLearning({snapshotBytes,expectedSha256:'0'.repeat(64),kind:'education',definitions}),/digest/);
 assert.throws(()=>reviewHistoricalLearning({snapshotBytes,expectedSha256:createHash('sha256').update(snapshotBytes).digest('hex'),kind:'leadership',definitions}),/framing/);
 assert.throws(()=>learning('education',[{source_entity:'CompetencyRecord',record:{id:'c',learner_name:'Alpha',learner_type:'human'}}]),/non-agent/);
});
test('ambiguous names stay review-only',()=>{
 const out=learning('education',[{source_entity:'AgentEducationRecord',record:{id:'e',agent_name:'Alpha'}}],
 {profiles:[{agent_id:'a',name:'Alpha'},{agent_id:'b',name:'ALPHA'}]});
 assert.equal(out.records[0].state,'ambiguous_modern_name');assert.equal(out.matched_candidate_count,0);
});

import {reviewHistoricalWork} from './superteam-archive-crosswalk.mjs';
const trace=(id='trace-one',status='active')=>({id,trace_id:'event:'+id,agent_name:'Alpha',dispatch_order_id:'order',phase:'loading_context',status,detail:'private fixture prose'});
function workBatch(entity,records){
 const snapshotBytes=Buffer.from(entity==='AgentWorkTrace'?records.map(x=>JSON.stringify(x)).join('\n'):
 JSON.stringify({source_app:'Raven Nexus',entity,records}));
 return {entity,snapshotBytes,expectedSha256:createHash('sha256').update(snapshotBytes).digest('hex')};
}
test('overlapping batches deduplicate exact records and preserve conflicting versions',()=>{
 const a=workBatch('AgentWorkTrace',[trace(),trace('two')]);
 const b=workBatch('AgentWorkTrace',[trace(),trace('two','completed')]);
 const out=reviewHistoricalWork({batches:[a,b],definitions});
 assert.equal(out.input_record_count,4);assert.equal(out.distinct_entity_record_count,2);
 assert.equal(out.identical_repeat_count,1);assert.equal(out.conflicting_record_count,1);
 assert.equal(out.rows[1].versions.length,2);assert.equal(out.rows[1].execution_verified,false);
 assert.equal(JSON.stringify(out).includes('private fixture prose'),false);
});
test('historic memory pass and writeback never certify a current worker',()=>{
 const b=workBatch('AgentMemoryExecutionReceipt',[{id:'m',receipt_id:'r',agent_name:'Alpha',dispatch_order_id:'order',
 preflight_status:'completed',writeback_status:'completed',canary_pass:true,lessons:['private lesson']}]);
 const out=reviewHistoricalWork({batches:[b],definitions});
 assert.equal(out.rows[0].versions[0].historical_canary_pass,true);
 assert.equal(out.rows[0].memory_writeback_verified,false);
 assert.equal(out.commissioning_evidence_eligible,false);assert.equal(JSON.stringify(out).includes('private lesson'),false);
});
test('work review rejects duplicate records inside one batch, repeat snapshot and digest mismatch',()=>{
 const b=workBatch('AgentWorkTrace',[trace()]);
 assert.throws(()=>reviewHistoricalWork({batches:[b,b],definitions}),/duplicate snapshot/);
 assert.throws(()=>reviewHistoricalWork({batches:[workBatch('AgentWorkTrace',[trace(),trace()])],definitions}),/duplicate record/);
 assert.throws(()=>reviewHistoricalWork({batches:[{...b,expectedSha256:'0'.repeat(64)}],definitions}),/digest/);
});
