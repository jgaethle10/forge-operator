import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {resolveFaieStateBinding} from './fabric-faie-state-binding.mjs';
const configured='/var/lib/evercraft/faie';
const fallback='/tmp/evercraft-fabric-faIE';
const bind=(options={})=>resolveFaieStateBinding({tmpDir:'/tmp',...options});
test('unconfigured state remains temporary',()=>{
 assert.deepEqual(bind(),{stateDir:fallback,persistence:'private_tmp_rebuildable'});
});
test('configured boot root actually selected',()=>{
 assert.deepEqual(bind({configuredDir:configured}),{stateDir:configured,persistence:'configured_persistent_or_operator_managed'});
});
test('explicit same root matches configured root',()=>{
 assert.equal(bind({stateDir:configured,configuredDir:configured}).persistence,'configured_persistent_or_operator_managed');
});
test('explicit alternate root cannot borrow ambient durability claim',()=>{
 assert.equal(bind({stateDir:fallback,configuredDir:configured}).persistence,'explicit_state_binding_unverified');
});
test('explicit path alone does not establish custody',()=>{
 assert.equal(bind({stateDir:configured}).persistence,'explicit_state_binding_unverified');
});
test('relative and filesystem root configuration cannot claim durability',()=>{
 for(const d of ['relative','/'])assert.equal(bind({configuredDir:d}).persistence,'explicit_state_binding_unverified');
});
test('injected external runtime cannot borrow configured claim',()=>{
 assert.equal(bind({configuredDir:configured,externalRuntime:true}).persistence,'external_runtime_binding_unverified');
});
test('startup selection remains immutable after input changes',()=>{
 const opts={configuredDir:configured};
 const result=bind(opts);
 opts.configuredDir=fallback;
 assert.equal(result.stateDir,configured);
 assert.ok(Object.isFrozen(result));
 assert.throws(()=>{result.persistence='fake';},TypeError);
});
