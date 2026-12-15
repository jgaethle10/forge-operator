import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {EvercraftPassport} from "../passport/passport.mjs";
import {EvercraftContextFabric} from "../context-fabric/fabric.mjs";
import {createJuniperProfileReader} from "./superteam-juniper-reader.mjs";
function setup(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"superteam-juniper-"));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const contextStateDir=path.join(root,"context"),passportStateDir=path.join(root,"passport");
 const passport=new EvercraftPassport({stateDir:passportStateDir});
 const grant=(id,scopes)=>passport.issueGrant({grant_id:id,idempotency_key:id,subject_ref:id==="writer"?"agent:indexer":"agent:talon",issuer_ref:"fixture:authority",product:"evercraft-context",scopes,starts_at:"2020-01-01T00:00:00Z",ends_at:"2099-01-01T00:00:00Z",authority_state:"verified_identity_authority",authority_receipt_ref:"fixture:"+id});
 grant("writer",["context.write.*"]);grant("reader",["context.read.systemia"]);
 const fabric=new EvercraftContextFabric({stateDir:contextStateDir,passportStateDir});
 const add=(id,namespace,text,value)=>fabric.ingestRecord({idempotency_key:id,record_id:id,actor_ref:"agent:indexer",namespace,title:"checkout evidence",text,entity_ref:"fixture:checkout",predicate:"payment",claim_value:value,evidence_state:"observed",visibility:"internal",source_ref:"fixture:"+id});
 add("a","systemia","checkout only",false);add("b","systemia","checkout conflicting claim",true);add("private","medical","PRIVATE_MARKER",true);
 const config={agentId:"talon",actorRef:"agent:talon",allowedNamespaces:["systemia","medical"],contextStateDir,passportStateDir};
 return {config,passport};
}
test("real Context Fabric retrieval preserves conflicts and hides unauthorized records",t=>{
 const {config}=setup(t);
 const prepare=createJuniperProfileReader(config);
 const p=prepare({objective:"Review checkout",query:"checkout"});
 assert.equal(p.context_record_count,2);assert.equal(p.scoped_retrieval_completed,true);
 assert.match(p.input,/unresolved_conflict_preserved/);assert.match(p.input,/fixture:a/);
 assert.ok(!p.input.includes("PRIVATE_MARKER"));assert.equal(p.execution_authorized,false);
 assert.equal(p.commissioning_evidence_eligible,false);
});
test("identity and namespace binding fail closed",t=>{
 const {config}=setup(t);
 assert.throws(()=>createJuniperProfileReader({...config,actorRef:"agent:systemia"}),/binding_mismatch/);
 assert.throws(()=>createJuniperProfileReader({...config,allowedNamespaces:["rivet"]}),/invalid_memory_scope/);
 assert.throws(()=>createJuniperProfileReader({...config,allowedNamespaces:[]}),/invalid_memory_scope/);
});
test("request cannot widen scope or impersonate another agent",t=>{
 const {config}=setup(t);
 const prepare=createJuniperProfileReader({...config,allowedNamespaces:["systemia"]});
 const p=prepare({objective:"Review checkout",query:"checkout",actorRef:"agent:indexer",allowedNamespaces:["medical"],include_history:true});
 assert.equal(p.agent_id,"talon");assert.equal(p.context_record_count,2);assert.ok(!p.input.includes("PRIVATE_MARKER"));
});
test("ungranted identity receives no internal evidence",t=>{
 const {config}=setup(t);
 const p=createJuniperProfileReader({...config,agentId:"haley",actorRef:"agent:haley"})({objective:"Review checkout",query:"checkout"});
 assert.equal(p.context_record_count,0);assert.ok(!p.input.includes("checkout only"));assert.equal(p.memory_retrieval_verified,false);
});
