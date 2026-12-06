// Owner diagnostic; metadata validation only, not a customer or inference execution.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {preflight} from "./academy-research-pilot-preflight.mjs";
const defaultRoot=process.env.EVERCRAFT_LOCAL_ORGANISM_ROOT||path.join(os.homedir(),".local","state","evercraft","organism");
function readOwnedToken(file){
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const st=fs.fstatSync(fd);
  if(!st.isFile()||st.uid!==process.getuid()||(st.mode&0o077)!==0||st.size<32||st.size>4096)throw Error("unsafe_token_file");
  const token=fs.readFileSync(fd,"utf8").trim();
  if(!/^[A-Za-z0-9_-]{32,256}$/.test(token))throw Error("invalid_token");
  return token;
 }finally{fs.closeSync(fd)}
}
export async function ownerCheck({fetchImpl=globalThis.fetch,inspect=preflight,readToken=readOwnedToken,stateRoot=defaultRoot}={}){
 const status=await inspect(fetchImpl);
 const g=status.checks.gateway,r=status.checks.raven;
 const out={...status,schema:"evercraft.academy.research-owner-check.v1",model_metadata_verified:false,model_validation:"not_attempted",validation_receipt_present:false};
 if(g.state!=="reachable"||!g.loopback_only||g.provider_class!=="local_ollama"||!g.model_configured||!g.credentials_not_exposed){
  out.model_validation="local_gateway_not_verified";return out;
 }
 let token;
 try{token=readToken(path.join(stateRoot,"compute","services","systemia-core",".private-bindings","raven","inference-gateway-token"))}
 catch{out.model_validation="owner_token_unavailable_or_unsafe";return out}
 try{
  const response=await fetchImpl("http://127.0.0.1:4322/v1/validate",{method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),headers:{"content-type":"application/json",authorization:"Bearer "+token},body:JSON.stringify({schema:"evercraft.raven.inference-validation.request.v1"})});
  if(!response.ok){out.model_validation="gateway_validation_blocked";return out}
  const b=await response.json();
  if(b.ok!==true||b.status!=="available"||b.provider!=="ollama"||b.inference_performed!==false||b.prompt_sent!==false||b.external_side_effects_authorized!==false||b.raw_credential_returned!==false||typeof b.validation_receipt!=="string"||!/^sha256:[a-f0-9]{64}$/.test(b.validation_receipt)){
   out.model_validation="unexpected_validation_response";return out
  }
  out.model_metadata_verified=true;out.model_validation="local_model_available";out.validation_receipt_present=true;
  out.next=r.state==="reachable"&&r.loopback_only&&r.team_review_enabled?"Prove one authorized synthetic research inference through the existing Systemia Raven route; then verify restricted participant access.":"Restore the admitted Raven team-review runtime; the local model metadata is available.";
  return out;
 }catch{out.model_validation="validation_unreachable_or_invalid";return out}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 try{console.log(JSON.stringify(await ownerCheck(),null,2))}
 catch{console.log(JSON.stringify({schema:"evercraft.academy.research-owner-check.v1",state:"diagnostic_failed",live_inference_verified:false,participant_access_verified:false,paid_access_ready:false}));process.exitCode=1}
}
