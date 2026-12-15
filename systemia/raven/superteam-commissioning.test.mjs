import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evaluateCommissioning, REQUIRED_PROOFS } from "./superteam-commissioning.mjs";
const registry=JSON.parse(readFileSync(new URL("./superteam-recovery.json",import.meta.url),"utf8"));
const revision="a".repeat(40), now=1000;
function fixture(){
 const refs={}, store=new Map();
 REQUIRED_PROOFS.forEach((kind,i)=>{
   const ref="sha256:"+String(i+1).padStart(64,"0");
   refs[kind]=ref;
   store.set(ref,{receipt_hash:ref,agent_id:"raven",revision,proof_kind:kind,verification_state:"independently_verified",outcome:"pass",revoked:false,synthetic:false,observed_at_ms:500,expires_at_ms:2000});
 });
 const args={registry,agentId:"raven",revision,receiptRefs:refs,lookupVerifiedReceipt:r=>store.get(r),now};
 return {args,refs,store};
}
test("all tracked identities require both DNA layers",()=>{
 assert.equal(registry.agents.length,24);
 assert.equal(new Set(registry.agents.map(a=>a.id)).size,24);
 for(const a of registry.agents) assert.deepEqual(a.required_dna,["sentinel","juniper"]);
});
test("complete trusted fixture only permits operator review",()=>{
 const {args}=fixture();const r=evaluateCommissioning(args);
 assert.equal(r.state,"eligible_for_operator_review");assert.equal(r.accepted_proofs.length,8);assert.equal(r.execution_authorized,false);
});
test("current register alone cannot commission any agent",()=>{
 for(const a of registry.agents) assert.equal(evaluateCommissioning({registry,agentId:a.id,revision}).state,"held");
});
for(const kind of REQUIRED_PROOFS) test("missing "+kind+" holds",()=>{
 const {args,refs}=fixture();delete refs[kind];assert.equal(evaluateCommissioning(args).state,"held");
});
for(const [field,value] of [["agent_id","talon"],["revision","b".repeat(40)],["proof_kind","juniper_learning"],["verification_state","self_reported"],["outcome","fail"],["revoked",true],["synthetic",true],["expires_at_ms",1000],["observed_at_ms",1001]]) test("rejects "+field,()=>{
 const {args,refs,store}=fixture();store.get(refs.sentinel_defense)[field]=value;assert.equal(evaluateCommissioning(args).state,"held");
});
test("duplicate proof ref rejected",()=>{const {args,refs}=fixture();refs.juniper_learning=refs.sentinel_defense;assert.equal(evaluateCommissioning(args).state,"held");});
test("untrusted or unavailable lookup holds",()=>{const {args}=fixture();assert.equal(evaluateCommissioning({...args,lookupVerifiedReceipt:undefined}).state,"held");assert.equal(evaluateCommissioning({...args,lookupVerifiedReceipt:()=>{throw Error("offline")}}).state,"held");});
test("unknown identity and missing DNA hold",()=>{const {args}=fixture();assert.equal(evaluateCommissioning({...args,agentId:"unknown"}).state,"held");assert.equal(evaluateCommissioning({...args,registry:{agents:[{id:"raven",required_dna:["sentinel"]}]}}).state,"held");});
