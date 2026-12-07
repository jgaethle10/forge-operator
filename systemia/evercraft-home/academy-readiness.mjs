// Read-only observation. No credentials, participant data, inference, allocation,
// account creation, deployment, or activation. Health is not authorization.
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
const PUBLIC="https://fabric.systemiacommandcenters.com/home";
const RAVEN="http://127.0.0.1:4321";
const GATEWAY="http://127.0.0.1:4322";
const LOCAL_HOME="http://127.0.0.1:4310";
const sha=x=>"sha256:"+createHash("sha256").update(JSON.stringify(x)).digest("hex");
async function read(fetchImpl,url){
 try{
  const res=await fetchImpl(url,{method:"GET",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(5000)});
  const reader=res.body.getReader();let total=0,chunks=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>262144){await reader.cancel();return {status:res.status,text:"",json:null,contentType:"",csp:"",cache:""}}chunks.push(Buffer.from(value))}}finally{reader.releaseLock()}
  const text=Buffer.concat(chunks).toString("utf8");
  let json=null;try{json=JSON.parse(text)}catch{}
  return {status:res.status,text,json,contentType:res.headers.get("content-type")||"",csp:res.headers.get("content-security-policy")||"",cache:res.headers.get("cache-control")||""};
 }catch{return {status:null,text:"",json:null,contentType:"",csp:"",cache:""}}
}
function classifyHome(health,workspace,session){
 const h=health.json;
 const home=health.status===200&&h?.ok===true&&h.service==="evercraft-home"&&h.runtime==="Evercraft Compute"&&h.authority==="evercraft"&&h.auth_mode==="passport"&&h.base44_required===false&&h.external_ai_required===false;
 const release=home&&typeof h.source_release_ref==="string"&&/^[a-f0-9]{40}$/.test(h.source_release_ref)?h.source_release_ref:null;
 const guarded=workspace.contentType.startsWith("text/html")&&workspace.cache.includes("no-store")&&workspace.csp.includes("frame-ancestors 'none'")&&workspace.csp.includes("form-action 'none'");
 const enabled=guarded&&workspace.status===200&&workspace.text.includes('id="research-panel"')&&workspace.text.includes('id="login-panel"')&&workspace.text.includes("Explore your research question");
 const disabled=guarded&&workspace.status===503&&workspace.text.includes("Research pilot not available")&&!workspace.text.includes('type="password"')&&!workspace.text.includes("<script");
 const anonDenied=session.status===401&&session.json?.ok===false&&session.json.state==="participant_session_required";
 const anonUnavailable=session.status===503&&session.json?.ok===false&&session.json.state==="research_pilot_not_enabled";
 const state=!home?"home_unverified":enabled&&anonDenied?"configured_anonymous_denied":disabled&&(anonUnavailable||anonDenied)?"workspace_disabled": "route_unverified";
 return {state,home_verified:home,source_release_ref:release,workspace_status:workspace.status,session_status:session.status,workspace_configured:state==="configured_anonymous_denied",anonymous_access_denied:home&&anonDenied,participant_access_verified:false,live_inference_verified:false};
}
export async function observeAcademyReadiness({mode="local",fetchImpl=globalThis.fetch,now=()=>new Date()}={}){
 if(!["local","public"].includes(mode))throw Error("invalid_observation_mode");
 const origin=mode==="local"?LOCAL_HOME:PUBLIC;
 const [health,workspace,session]=await Promise.all(["/api/health","/api/academy/workspace","/api/academy/session"].map(p=>read(fetchImpl,origin+p)));
 const home=classifyHome(health,workspace,session);
 let resident=null;
 if(mode==="local"){
  const [r,g]=await Promise.all([read(fetchImpl,RAVEN+"/health"),read(fetchImpl,GATEWAY+"/health")]);
  const raven=r.status===200&&r.json?.ok===true&&r.json.service==="raven-nexus-private"&&r.json.loopback_only===true&&r.json.local_only_constraint_supported===true;
  const profile=raven&&r.json.academy_research_profile_supported===true&&r.json.internal_readonly_team_review_enabled===true;
  const ollama=g.status===200&&g.json?.ok===true&&g.json.service==="raven-inference-gateway"&&g.json.loopback_only===true&&g.json.local_only_constraint_supported===true&&g.json.provider==="ollama"&&typeof g.json.model==="string"&&!!g.json.model.trim();
  resident={raven_healthy:raven,research_profile_supported:profile,ollama_gateway_healthy:ollama,model_name:ollama&&/^[a-zA-Z0-9._:/-]{1,160}$/.test(g.json.model)?g.json.model:null,raven_status:r.status,gateway_status:g.status};
 }
 const blockers=[];
 if(!home.workspace_configured)blockers.push(home.state);
 if(mode==="local"&&!resident.research_profile_supported)blockers.push("owned_raven_research_profile_unverified");
 if(mode==="local"&&!resident.ollama_gateway_healthy)blockers.push("owned_ollama_gateway_unverified");
 blockers.push("physical_allocation_and_isolation_not_verified","authenticated_participant_session_not_verified","live_research_inference_not_verified");
 const body={schema:"evercraft.academy.readiness-observation.v1",mode,observed_at:now().toISOString(),home,resident,blockers,production_ready:false,credentials_used:false,inference_requested:false,mutation_performed:false};
 return {...body,receipt_hash:sha(body)};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const mode=process.argv[2]||"local";
 console.log(JSON.stringify(await observeAcademyReadiness({mode}),null,2));
}
