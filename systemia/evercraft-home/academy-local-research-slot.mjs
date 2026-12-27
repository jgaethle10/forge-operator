// Exclusive admission slot inside an already allocated owned Raven resident.
// This does NOT allocate hardware, certify isolation, enforce CPU/RAM limits or
// create a Compute lease. The existing supervisor must verify those conditions
// before permitting a reservation. Unknown outcomes deliberately remain held.
import fs from "node:fs";
import path from "node:path";
import {createHash,randomUUID} from "node:crypto";
const digest=x=>"sha256:"+createHash("sha256").update(JSON.stringify(x)).digest("hex");
const isHash=x=>typeof x==="string"&&/^sha256:[a-f0-9]{64}$/.test(x);
const refused=()=>({reserved:false});
function assertRoot(root){
 if(typeof root!=="string"||!path.isAbsolute(root))throw Error("academy_slot_private_root_required");
 const st=fs.lstatSync(root);
 if(fs.realpathSync(root)!==path.resolve(root)||!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o077)!==0)
  throw Error("academy_slot_private_root_required");
}
function writeExclusive(file,body){
 const fd=fs.openSync(file,"wx",0o600);
 try{fs.writeFileSync(fd,JSON.stringify(body)+"\n");fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
export function createAcademyLocalResearchSlot({stateDir,repoRoot,verifyResidentAllocation,fetchImpl=globalThis.fetch}={}){
 if(typeof verifyResidentAllocation!=="function"||typeof fetchImpl!=="function")throw Error("academy_slot_supervisor_required");
 assertRoot(stateDir);
 if(typeof repoRoot!=="string"||!path.isAbsolute(repoRoot))throw Error("academy_slot_source_root_required");
 const root=fs.realpathSync(stateDir),source=fs.realpathSync(repoRoot);
 if(root===source||root.startsWith(source+path.sep)||source.startsWith(root+path.sep))throw Error("academy_slot_source_overlap");
 const lock=path.join(root,"active");
 const history=path.join(root,"history");
 try{fs.mkdirSync(history,{mode:0o700})}catch(e){if(e.code!=="EEXIST")throw e}
 assertRoot(history);
 async function health(url,service){
  const r=await fetchImpl(url+"/health",{redirect:"error",signal:AbortSignal.timeout(3000),cache:"no-store"});
  const b=await r.json();
  if(!r.ok||b?.ok!==true||b.service!==service||b.loopback_only!==true||b.local_only_constraint_supported!==true)throw Error("academy_owned_runtime_unavailable");
  return b;
 }
 return async function reserveLocal(req={}){
  if(req.scope!=="home.research.pilot"||req.workload_class!=="academy.research"||req.provider!=="ollama"||req.zero_spend_only!==true||
     typeof req.subject!=="string"||!/^user:academy:[a-f0-9]{64}$/.test(req.subject)||typeof req.grant_id!=="string"||!req.grant_id||!isHash(req.request_fingerprint))return refused();
  assertRoot(root);
  try{fs.mkdirSync(lock,{mode:0o700})}catch(e){if(e.code==="EEXIST")return refused();throw e}
  const id="academy-slot:"+randomUUID();
  let proof;
  try{
   const raven=await health("http://127.0.0.1:4321","raven-nexus-private");
   const gateway=await health("http://127.0.0.1:4322","raven-inference-gateway");
   if(gateway.provider!=="ollama"||typeof gateway.model!=="string"||!gateway.model.trim())throw Error("academy_local_model_required");
   const binding=Object.freeze({subject:req.subject,grant_id:req.grant_id,request_fingerprint:req.request_fingerprint,
     reservation_id:id,provider:"ollama",model:gateway.model,workload_class:"academy.research",zero_spend_only:true});
   proof=await verifyResidentAllocation(binding);
   // A live health check alone proves no resource allocation or data isolation.
   // Require trusted supervisor evidence for the exact request and allocated
   // resident, including enforced boundaries, not merely an owned-node label.
   if(proof?.approved!==true||proof.owned_allocation_active!==true||proof.local_only!==true||
      proof.zero_spend_only!==true||proof.isolated_data!==true||proof.resource_limits_enforced!==true||
      !isHash(proof.allocation_receipt_ref)||!Object.keys(binding).every(k=>proof[k]===binding[k])||
      !(Date.parse(proof.expires_at)>Date.now()))throw Error("academy_slot_allocation_unverified");
   writeExclusive(path.join(lock,"reservation.json"),{schema:"evercraft.academy.research-slot.v1",reservation_id:id,
     request_fingerprint:req.request_fingerprint,subject_hash:digest(req.subject),allocation_receipt_ref:proof.allocation_receipt_ref,
     model:gateway.model,recorded_at:new Date().toISOString()});
  }catch{
   // No dispatch has occurred; remove only this lock, never an earlier hold.
   if(!fs.existsSync(path.join(lock,"reservation.json")))fs.rmdirSync(lock);
   return refused();
  }
  let closed=false;
  return {reserved:true,local_only:true,zero_spend_only:true,isolated_data:true,
   subject:req.subject,grant_id:req.grant_id,request_fingerprint:req.request_fingerprint,reservation_id:id,
   async finalize(outcome={}){
    if(closed)throw Error("academy_slot_already_finalized");
    closed=true;
    const record=JSON.parse(fs.readFileSync(path.join(lock,"reservation.json"),"utf8"));
    if(record.reservation_id!==id)throw Error("academy_slot_identity_mismatch");
    const known=outcome.state==="not_dispatched"||(outcome.state==="completed"&&isHash(outcome.receipt_ref));
    const body={schema:"evercraft.academy.research-slot-outcome.v1",reservation_id:id,state:known?outcome.state:"unknown",
      receipt_ref:known&&outcome.state==="completed"?outcome.receipt_ref:null,recorded_at:new Date().toISOString()};
    // Persist the terminal observation before making the slot reusable.
    writeExclusive(path.join(history,id.slice("academy-slot:".length)+".json"),{...body,receipt_hash:digest(body)});
    if(!known)return; // No auto-expiry, crash recovery or second dispatch.
    fs.unlinkSync(path.join(lock,"reservation.json"));fs.rmdirSync(lock);
   }};
 };
}
