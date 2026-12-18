import fs from "node:fs";
import path from "node:path";
import {randomUUID} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {classifyResearchEvidence} from "./evaluated-research-evidence.mjs";

const MAX_BYTES=256*1024;
const fail=reason=>{throw Error("evaluated_evidence_custody:"+reason);};
function ownerOnly(st){
 return st.uid===process.getuid()&&(st.mode&0o077)===0;
}
function privateRoot(root){
 if(typeof root!=="string"||!path.isAbsolute(root)||path.resolve(root)!==root)fail("absolute_normalized_root_required");
 const st=fs.lstatSync(root);
 if(!st.isDirectory()||!ownerOnly(st)||fs.realpathSync(root)!==root)fail("unsafe_root");
 return root;
}
function recordPath(root,id){
 if(typeof id!=="string"||!/^sha256:[a-f0-9]{64}$/.test(id))fail("invalid_receipt_id");
 return path.join(root,id.slice(7)+".json");
}
function readRecord(file){
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const st=fs.fstatSync(fd);
  if(!st.isFile()||!ownerOnly(st)||st.size<1||st.size>MAX_BYTES)fail("unsafe_record");
  const buffer=Buffer.alloc(st.size+1);
  let size=0;
  while(size<buffer.length){
   const n=fs.readSync(fd,buffer,size,buffer.length-size,null);
   if(n===0)break;
   size+=n;
  }
  if(size!==st.size)fail("record_size_changed");
  try{return JSON.parse(buffer.subarray(0,size).toString("utf8"));}
  catch{fail("invalid_json");}
 }finally{fs.closeSync(fd);}
}
function syncDirectory(root){
 const fd=fs.openSync(root,fs.constants.O_RDONLY|fs.constants.O_DIRECTORY|fs.constants.O_NOFOLLOW);
 try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
}
function verifiedRead(root,id,expected){
 const record=readRecord(recordPath(root,id));
 if(!isDeepStrictEqual(record,expected))fail("record_mismatch");
 return record;
}

// Explicit owner-operated custody only. Root must already exist on a
// trusted local POSIX filesystem; no directory creation, scanning, raw
// source storage, model training, network or automatic memory admission.
// A same-UID writer is outside this boundary. Hashes are not signatures.
export function preserveEvaluatedEvidence({root,request,result,ownerAuthorized=false}={}){
 if(ownerAuthorized!==true)fail("explicit_custody_authorization_required");
 // Request read-only constraints describe the research execution, not
 // permission to persist it. This separate opt-in is required.
 root=privateRoot(root);
 const evaluated=classifyResearchEvidence(request,result);
 const id=evaluated.receipt_hash;
 const file=recordPath(root,id);
 const bytes=Buffer.from(JSON.stringify(evaluated,null,2)+"\n","utf8");
 if(bytes.length>MAX_BYTES)fail("record_budget");
 try{
  verifiedRead(root,id,evaluated);
  return {status:"reused",receipt_hash:id,entries:evaluated.entries.length,trusted_memory_admission:false};
 }catch(error){if(error.code!=="ENOENT")throw error;}
 const temp=path.join(root,".custody-"+randomUUID()+".tmp");
 const fd=fs.openSync(temp,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL|fs.constants.O_NOFOLLOW,0o600);
 try{
  try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
  let status="created";
  try{fs.linkSync(temp,file);}catch(error){if(error.code!=="EEXIST")throw error;status="reused";}
  verifiedRead(root,id,evaluated);
  fs.unlinkSync(temp);
  syncDirectory(root);
  return {status,receipt_hash:id,entries:evaluated.entries.length,trusted_memory_admission:false};
 }finally{
  try{fs.unlinkSync(temp);}catch(error){if(error.code!=="ENOENT")throw error;}
 }
}

// Retrieval requires the exact separately retained source pair and
// deterministic reclassification. Never returns a trusted knowledge claim.
export function readEvaluatedEvidence({root,receiptHash,request,result}={}){
 root=privateRoot(root);
 const expected=classifyResearchEvidence(request,result);
 if(receiptHash!==expected.receipt_hash)fail("source_binding_mismatch");
 return verifiedRead(root,receiptHash,expected);
}
