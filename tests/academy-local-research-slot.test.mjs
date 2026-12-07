import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {createAcademyLocalResearchSlot} from "../systemia/evercraft-home/academy-local-research-slot.mjs";
const req={scope:"home.research.pilot",workload_class:"academy.research",provider:"ollama",zero_spend_only:true,
 subject:"user:academy:"+"a".repeat(64),grant_id:"fixture:grant",request_fingerprint:"sha256:"+"b".repeat(64)};
test("one durable slot; health alone is not proof; uncertain completion survives reconstruction",async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"academy-slot-"));
 try{
  let provider="ollama",approved=false,checks=0;
  const config={stateDir:root,repoRoot:process.cwd(),fetchImpl:async(url,options)=>{
   assert.equal(options.redirect,"error");
   assert.ok(["http://127.0.0.1:4321/health","http://127.0.0.1:4322/health"].includes(url));
   return {ok:true,json:async()=>({ok:true,service:url.includes("4321")?"raven-nexus-private":"raven-inference-gateway",
    loopback_only:true,local_only_constraint_supported:true,provider,model:"synthetic-model"})};
  },verifyResidentAllocation:async x=>{checks++;return {...x,approved,owned_allocation_active:true,local_only:true,
   isolated_data:true,resource_limits_enforced:true,allocation_receipt_ref:"sha256:"+"c".repeat(64),expires_at:new Date(Date.now()+60000).toISOString()}}};
  const reserve=createAcademyLocalResearchSlot(config);
  assert.equal((await reserve(req)).reserved,false);
  assert.equal(fs.existsSync(path.join(root,"active")),false);
  approved=true;provider="openai";
  assert.equal((await reserve(req)).reserved,false);assert.equal(checks,1);
  provider="ollama";
  assert.equal((await reserve({...req,zero_spend_only:false})).reserved,false);
  const both=await Promise.all([reserve(req),reserve(req)]);
  assert.equal(both.filter(x=>x.reserved).length,1);
  const first=both.find(x=>x.reserved);
  assert.equal((await createAcademyLocalResearchSlot(config)(req)).reserved,false);
  await first.finalize({state:"not_dispatched"});
  assert.equal(fs.existsSync(path.join(root,"active")),false);
  const second=await reserve(req);assert.equal(second.reserved,true);
  await second.finalize({state:"completed",receipt_ref:"sha256:"+"d".repeat(64)});
  const third=await reserve(req);assert.equal(third.reserved,true);
  await third.finalize({state:"unknown"});
  assert.equal((await createAcademyLocalResearchSlot(config)(req)).reserved,false);
  assert.equal(fs.readdirSync(path.join(root,"history")).length,3);
  assert.equal(fs.existsSync(path.join(root,"active","reservation.json")),true);
  assert.equal(fs.statSync(path.join(root,"active","reservation.json")).mode&0o077,0);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
test("mismatched or unenforced allocation and unsafe root fail closed",async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"academy-slot-"));
 try{
  const config={stateDir:root,repoRoot:process.cwd(),fetchImpl:async url=>({ok:true,json:async()=>({ok:true,service:url.includes("4321")?"raven-nexus-private":"raven-inference-gateway",loopback_only:true,local_only_constraint_supported:true,provider:"ollama",model:"fixture"})}),
   verifyResidentAllocation:async x=>({...x,approved:true,owned_allocation_active:true,local_only:true,isolated_data:true,resource_limits_enforced:false,allocation_receipt_ref:"sha256:"+"c".repeat(64),expires_at:new Date(Date.now()+60000).toISOString()})};
  assert.equal((await createAcademyLocalResearchSlot(config)(req)).reserved,false);
  fs.chmodSync(root,0o755);
  assert.throws(()=>createAcademyLocalResearchSlot(config),/private_root_required/);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
