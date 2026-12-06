// Owner-host diagnostic only: no inference, credentials, writes or service changes.
import {pathToFileURL} from "node:url";
const endpoints=Object.freeze([
 ["home","http://127.0.0.1:4310/health","evercraft-home"],
 ["raven","http://127.0.0.1:4321/health","raven-nexus-private"],
 ["gateway","http://127.0.0.1:4322/health","raven-inference-gateway"]
]);
export async function preflight(fetchImpl=globalThis.fetch){
 const results={};
 for(const [key,url,service] of endpoints){
  try{
   const res=await fetchImpl(url,{method:"GET",redirect:"error",signal:AbortSignal.timeout(3000),headers:{accept:"application/json"}});
   if(!res.ok){results[key]={state:"http_failure",status:res.status};continue}
   const b=await res.json();
   if(b?.service!==service||b.ok!==true){results[key]={state:"identity_or_health_mismatch"};continue}
   if(key==="home")results[key]={state:"reachable",passport:b.auth_mode==="passport",identity_configured:b.identity_login_configured===true,owner_bootstrapped:b.owner_bootstrapped===true,raven_configured:b.raven_readonly_execution_configured===true};
   if(key==="raven")results[key]={state:"reachable",loopback_only:b.loopback_only===true,team_review_enabled:b.internal_readonly_team_review_enabled===true};
   if(key==="gateway")results[key]={state:"reachable",loopback_only:b.loopback_only===true,provider_class:b.provider==="ollama"?"local_ollama":["gemini","openai"].includes(b.provider)?"external_provider":"unknown",model_configured:typeof b.model==="string"&&!!b.model.trim(),credentials_not_exposed:b.raw_credentials_exposed===false};
  }catch{results[key]={state:"unreachable_or_invalid"}}
 }
 const {home,raven,gateway}=results;
 const candidate=home.state==="reachable"&&home.passport&&home.identity_configured&&home.owner_bootstrapped&&home.raven_configured&&raven.state==="reachable"&&raven.loopback_only&&raven.team_review_enabled&&gateway.state==="reachable"&&gateway.loopback_only&&gateway.provider_class==="local_ollama"&&gateway.model_configured&&gateway.credentials_not_exposed;
 return {schema:"evercraft.academy.research-pilot-preflight.v1",checks:results,local_no_external_provider_candidate:Boolean(candidate),live_inference_verified:false,participant_access_verified:false,public_https_verified:false,paid_access_ready:false,actions:{inference:0,account_changes:0,service_changes:0,spend:0},next:candidate?"Owner-scoped synthetic inference and restricted participant admission must be independently proven.":"Resolve missing local authority or runtime prerequisites through Systemia; do not expose private ports or enable a paid provider."};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 console.log(JSON.stringify(await preflight(),null,2));
}
