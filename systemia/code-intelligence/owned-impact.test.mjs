import test from 'node:test';
import assert from 'node:assert/strict';
import {planOwnedImpact} from './owned-impact.mjs';

function snapshot(){
  const file=(p,id)=>({node_key:id,node_type:'file',file_path:p,display_name:p});
  const mod=(s,id)=>({node_key:id,node_type:'module',display_name:s});
  const src='systemia/organism/core.mjs';
  const runner='systemia/organism/runner.mjs';
  const t='tests/core.test.mjs';
  return {
    source_revision:'fixture-rev-1',
    nodes:[
      file(src,'f-core'),file(runner,'f-runner'),file(t,'f-test'),
      mod('./core.mjs','m-core'),mod('../systemia/organism/runner.mjs','m-runner'),
      mod('../missing.mjs','m-missing')
    ],
    edges:[
      {edge_key:'e1',from_node_key:'f-runner',to_node_key:'m-core',
        relation_type:'imports',source_location:runner+':7',
        source_excerpt:"import './core.mjs'",parser_mode:'js_ts_literal_imports'},
      {edge_key:'e2',from_node_key:'f-test',to_node_key:'m-runner',
        relation_type:'imports',source_location:t+':3',
        source_excerpt:"import '../systemia/organism/runner.mjs'",parser_mode:'js_ts_literal_imports'},
      {edge_key:'e3',from_node_key:'f-test',to_node_key:'m-missing',
        relation_type:'imports',source_location:t+':4',
        source_excerpt:"import '../missing.mjs'",parser_mode:'js_ts_literal_imports'},
    ]
  };
}

test('owned graph reverse-import chain yields source-located test candidates',()=>{
  const out=planOwnedImpact(snapshot(),['systemia/organism/core.mjs']);
  assert.equal(out.state,'ADVISORY_PARTIAL_STATIC');
  assert.equal(out.boundary.authorizes_deployment,false);
  assert.equal(out.boundary.source_revision,'fixture-rev-1');
  assert.deepEqual(out.candidates.map(x=>x.file_path),[
    'systemia/organism/runner.mjs','tests/core.test.mjs'
  ]);
  assert.equal(out.suggested_tests.length,1);
  assert.equal(out.suggested_tests[0].depth,2);
  assert.equal(out.suggested_tests[0].chain[0].source_location,
    'systemia/organism/runner.mjs:7');
  assert.equal(out.suggested_tests[0].chain[1].source_location,'tests/core.test.mjs:3');
});
test('does not claim a missing import is a proven absent dependency',()=>{
  const out=planOwnedImpact(snapshot(),['systemia/organism/core.mjs']);
  assert.equal(out.counts.unresolved_relative_imports,1);
  assert.equal(out.unresolved[0].reason,'not_in_snapshot');
  assert.equal(out.boundary.complete_call_graph,false);
  assert.equal(out.boundary.code_coverage,'partial');
});
test('unknown or unsafe changed file holds with no inferred candidates',()=>{
  const missing=planOwnedImpact(snapshot(),['systemia/organism/absent.mjs']);
  assert.equal(missing.state,'HOLD_CHANGED_PATH_NOT_INDEXED');
  assert.deepEqual(missing.candidates,[]);
  for(const p of ['../private/key','/etc/passwd','systemia/../organism/core.mjs']){
    assert.throws(()=>planOwnedImpact(snapshot(),[p]),/unsafe_changed_path/);
  }
});
test('depth limit is respected and result is deterministic',()=>{
  const one=planOwnedImpact(snapshot(),['systemia/organism/core.mjs'],{maxDepth:1});
  assert.equal(one.suggested_tests.length,0);
  assert.equal(one.truncated,true); // A depth-two dependent remains.
  const first=planOwnedImpact(snapshot(),['systemia/organism/core.mjs']);
  const second=planOwnedImpact(snapshot(),['systemia/organism/core.mjs']);
  assert.deepEqual(first,second);
});
test('suspicious import outside root is unresolved, no guessed edge',()=>{
  const x=snapshot();
  x.nodes.push({node_key:'m-escape',node_type:'module',display_name:'../../outside.mjs'});
  x.edges.push({edge_key:'e4',from_node_key:'f-test',to_node_key:'m-escape',
    relation_type:'imports',source_location:'tests/core.test.mjs:6'});
  const out=planOwnedImpact(x,['tests/core.test.mjs']);
  assert.equal(out.counts.unresolved_relative_imports,2);
  assert.ok(out.unresolved.some(i=>i.reason==='unsafe_path'));
});
test('bound prevents unbounded impact enumeration',()=>{
  const out=planOwnedImpact(snapshot(),['systemia/organism/core.mjs'],{maxFiles:1});
  assert.equal(out.truncated,true);
  assert.equal(out.candidates.length,0);
});
