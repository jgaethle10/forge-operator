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
