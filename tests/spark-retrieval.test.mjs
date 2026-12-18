import test from 'node:test';
import assert from 'node:assert/strict';
import {buildIndex,rank,verifyPassage,evaluateKnownItems} from '../systemia/research/spark-retrieval.mjs';
const index=buildIndex([
 {id:'fixture-a',title:'Kidney filtration',text:'Synthetic renal marker.'},
 {id:'fixture-b',title:'Plant ecology',text:'Synthetic canopy marker.'},
 {id:'fixture-c',title:'Kidney filtration',text:'Synthetic renal marker.'}
]);
test('deterministic lexical ranking',()=>{
 assert.equal(rank(index,'renal')[0].id,'fixture-a');
 assert.equal(rank(index,'renal')[1].id,'fixture-c');
 assert.deepEqual(rank(index,'unmatched'),[]);
 assert.equal(rank(index,'canopy',1)[0].id,'fixture-b');
});
test('exact passage verification, not semantic entailment',()=>{
 assert.equal(verifyPassage(index,{id:'fixture-a',start:0,end:9,quote:'Synthetic'}),true);
 assert.equal(verifyPassage(index,{id:'fabricated',start:0,end:9,quote:'Synthetic'}),false);
 assert.equal(verifyPassage(index,{id:'fixture-a',start:0,end:9,quote:'Different'}),false);
 assert.equal(verifyPassage(index,{id:'fixture-a',start:-1,end:9,quote:'Synthetic'}),false);
});
test('MRR includes misses',()=>{
 assert.equal(evaluateKnownItems(index,[{query:'canopy',relevant:['fixture-b']},{query:'renal',relevant:['fixture-c']},{query:'absent',relevant:['fixture-a']}]).mrr,0.5);
});
test('reject duplicate identifiers',()=>{
 assert.throws(()=>buildIndex([{id:'x',title:'x',text:'y'},{id:'x',title:'x',text:'y'}]),/invalid_or_duplicate_id/);
});
