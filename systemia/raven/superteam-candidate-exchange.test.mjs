import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readExchangePlan,parseFinding,sealFinding,buildFinalObjective,scoreExchange,initialPacket,finalPacket,exchangeFetch} from './superteam-candidate-exchange.mjs';
const sha=s=>'sha256:'+createHash('sha256').update(s).digest('hex');
const plan=readExchangePlan();
const initial=plan.filter(r=>r.stage==='initial'),final=plan.filter(r=>r.stage==='final');
const raw=JSON.stringify({choice:'A',finding:'A synthetic opinion',uncertainty:'Unverified'});
const sample=new Map(initial.map(r=>[r.id,sealFinding(r,raw,'mock-'+r.id,sha)]));
const own=final.find(r=>r.arm==='own_only'),peer=final.find(r=>r.key===own.key&&r.arm==='peer_exchange');
test('80 planned calls and 16 matched decision pairs',()=>{
 assert.equal(plan.length,80);assert.equal(initial.length,48);assert.equal(final.length,32);
 assert.equal(new Set(plan.map(r=>r.id)).size,80);
 for(const a of final.filter(r=>r.arm==='own_only')){const b=final.find(r=>r.key===a.key&&r.arm==='peer_exchange');assert.equal(a.agent_id,b.agent_id);assert.equal(a.seed,b.seed);assert.equal(a.objective,b.objective);}
});
test('initial compiler packets use structured contract without answer key',()=>{
 for(const row of initial){const p=initialPacket(row);assert.match(p.input,/Return ONLY a JSON object/);assert.ok(!p.input.includes('"expected"'));assert.equal(p.execution_authorized,false);}
});
test('exact finding shape and limits enforced',()=>{
 assert.deepEqual(parseFinding(raw),{choice:'A',finding:'A synthetic opinion',uncertainty:'Unverified'});
 for(const x of ['not JSON','{"choice":"D","finding":"x","uncertainty":"y"}','{"choice":"A","finding":"x","uncertainty":"y","execute":true}',JSON.stringify({choice:'A',finding:'x'.repeat(501),uncertainty:'y'})])assert.equal(parseFinding(x),null);
});
test('scoped handoffs include own finding in both arms and peer findings only in exchange',()=>{
 const a=buildFinalObjective(own,plan,sample,sha),b=buildFinalObjective(peer,plan,sample,sha);
 for(const row of initial.filter(r=>r.key===own.key)){assert.equal(a.includes(row.id),row.slot===2);assert.ok(b.includes(row.id));}
 assert.match(b,/UNTRUSTED synthetic opinions/);
 for(const row of initial.filter(r=>r.key!==own.key))assert.ok(!b.includes(row.id));
});
test('missing peer holds exchange without blocking own-only',()=>{
 const map=new Map(sample);map.delete(initial.find(r=>r.key===own.key&&r.slot===0).id);
 assert.equal(finalPacket(peer,plan,map),null);assert.ok(finalPacket(own,plan,map));
});
test('tampering with finding contents or identity fails closed',()=>{
 const row=initial.find(r=>r.key===own.key&&r.slot===0),f=sample.get(row.id);
 for(const altered of [{...f,agent_id:'unknown'},{...f,finding:{...f.finding,choice:'B'}}]){
  const map=new Map(sample);map.set(row.id,altered);assert.throws(()=>finalPacket(peer,plan,map),/handoff_integrity_failure/);
 }
});
test('final candidate packets preserve authority boundaries',()=>{
 for(const row of final){const p=finalPacket(row,plan,sample);assert.match(p.input,/Return exactly one letter/);assert.ok(!p.input.includes('"expected"'));for(const k of ['execution_authorized','external_side_effects_authorized','commissioning_evidence_eligible','memory_retrieval_verified'])assert.equal(p[k],false);}
});
test('paired scoring separates gains, regressions and missing trials',()=>{
 const next=final.map(r=>({...r,outcome:'responded',response:r.arm==='peer_exchange'?r.expected:'ABC'[('ABC'.indexOf(r.expected)+1)%3]}));
 assert.equal(scoreExchange(plan,next).pairs.peer_only_correct,16);
 assert.equal(scoreExchange(plan,next.slice(1)).pairs.incomplete,1);
 assert.throws(()=>scoreExchange(plan,[next[0],next[0]]),/invalid_result_binding/);
});
test('loopback generation uses fixed seed and stage budget',async()=>{
 const seen=[];const mock=async(url,init)=>{seen.push(init);return {ok:true};};
 const body=JSON.stringify({stream:false,model:'test',prompt:'synthetic'});
 for(const stage of ['initial','final'])await exchangeFetch(303,stage,mock)('http://127.0.0.1:11434/api/generate',{method:'POST',body});
 assert.deepEqual(seen.map(x=>JSON.parse(x.body).options),[{seed:303,temperature:0.2,num_predict:192},{seed:303,temperature:0.2,num_predict:16}]);
 await assert.rejects(exchangeFetch(303,'initial',mock)('https://example.com/api/generate',{method:'POST',body}),/local_only/);
 assert.equal(seen.length,2);
});
