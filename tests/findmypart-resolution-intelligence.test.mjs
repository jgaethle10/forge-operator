import test from 'node:test';
import assert from 'node:assert/strict';
import {createRecoveryCase} from '../systemia/findmypart/recovery-engine.mjs';
import {buildFunctionalRequirements as profile,assessResolutionCandidate as assess,assessOutcomeReadiness as outcome} from '../systemia/findmypart/resolution-intelligence.mjs';
const candidate={candidate_id:'replacement_a',track:'interchange'};
const fixture=createRecoveryCase({description:'Broken shower valve cartridge',equipment:'Unknown shower'});
const input={function_statement:'Control water flow and temperature',function_source_ref:'observed_function',requirement_type:'HYDRAULIC',safety_class:'S0_COSMETIC',requirements:[{key:'interface',value:'Observed interface',state:'observed',source_ref:'photo_review'},{key:'temperature_rating',value:'',state:'unknown'}]};
const support=(key,extra={})=>({candidate_id:'replacement_a',evidence_id:'source_'+key,requirement_key:key,decision:'SUPPORTS_RESOLUTION',reviewed:true,review_notes:'Matches documented requirement',verification_status:'CORROBORATED',...extra});
test('unknown dimensions remain unknown; safety cannot be downgraded',()=>{
 const p=profile(fixture,input);
 assert.equal(p.safety_class,'S2_SAFETY_CRITICAL');
 assert.deepEqual(p.missing_keys,['temperature_rating']);
 assert.equal(p.definition_complete,false);
 assert.throws(()=>profile(fixture,{...input,requirements:[{key:'dimensions',value:'guessed'}]}));
});
test('source evidence is bound to candidate and requirement',()=>{
 const p=profile(fixture,input);
 const r=assess(p,candidate,[support('interface',{candidate_id:'replacement_b'}),support('temperature_rating')]);
 assert.equal(r.state,'needs_evidence');
 assert.deepEqual(r.missing_requirement_evidence,['interface','temperature_rating']);
 assert.equal(r.fitment_verified,false);
});
test('contradictory evidence blocks promotion even with strong support',()=>{
 const p=profile(fixture,input);
 const r=assess(p,candidate,[support('interface'),support('interface',{evidence_id:'conflict',decision:'CONTRADICTED'})]);
 assert.equal(r.state,'contradicted');
 assert.equal(r.solved_case_eligible,false);
});
test('complete candidate evidence still cannot claim actual repair',()=>{
 const p=profile(fixture,{...input,requirements:[{key:'interface',value:'Documented match',state:'documented',source_ref:'manual'}]});
 const r=assess(p,candidate,[support('interface')]);
 assert.equal(r.state,'candidate_for_qualified_review');
 assert.equal(r.qualified_review_required,true);
 assert.equal(outcome(r,{status:'WORKED'}).receipt_shape_complete,false);
 const claimed={status:'WORKED',installed_and_function_tested:true,validation_notes:'Synthetic installation outcome',test_receipt_ref:'test_receipt'};
 assert.equal(outcome(r,claimed).receipt_shape_complete,false);
 const held=outcome(r,{...claimed,qualified_review_ref:'qualified_review'});
 assert.equal(held.state,'outcome_receipt_requires_authentication');
 assert.equal(held.repaired_verified,false);
 assert.equal(held.memory_reuse_authorized,false);
});
test('prohibited and unreviewed paths never authorize manufacturing',()=>{
 const p=profile(fixture,{...input,safety_class:'S3_PROHIBITED'});
 const r=assess(p,{candidate_id:'replacement_a',track:'cad_fabrication'},[support('interface')]);
 assert.equal(r.state,'prohibited');
 assert.equal(r.fabrication_authorized,false);
});
