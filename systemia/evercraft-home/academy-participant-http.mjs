// Participant session boundary, using existing Identity and Passport. Separate grants for each action. No grant issuance.
import {createHmac,createHash} from "node:crypto";
import {verifyEvercraftSession,authorizeEvercraftHome} from "./identity.mjs";
import {IdentityRateLimiter} from "../identity/identity.mjs";
import {RESEARCH_SCOPE} from "./academy-research-pilot.mjs";
import {CONTRIBUTION_SCOPE} from "./academy-contribution-intake.mjs";
import {serveAcademyResearchWorkspace} from "./academy-research-workspace.mjs";
const origin="https://fabric.systemiacommandcenters.com";
const name="evercraft_academy_session";
const deny=(state)=>({ok:false,state,external_actions_authorized:false});
export function createAcademyParticipantHttp({identity,passport,signingKeys,identitySecret,identityKeyId,enabled=false,contributionEnabled=false,cookieBase="/",research,contribute,readBody,respond}={}){
 const cookiePath=cookieBase.replace(/\/$/,"")+"/api/academy/";
 const cookie=(value,age)=>name+"="+encodeURIComponent(value)+"; Path="+cookiePath+"; HttpOnly; SameSite=Strict; Secure; Max-Age="+age;
 const limiter=new IdentityRateLimiter({maxFailures:5,windowMs:1800000,blockMs:1800000});
 // Derive independent keys and non-overlapping key IDs; never accept Home tokens.
 const keyId=id=>"academy-"+createHash("sha256").update(String(id)).digest("hex").slice(0,32);
 const derive=secret=>createHmac("sha256",secret).update("evercraft.academy.research.session.v1").digest("hex");
 const academyKeys=Object.fromEntries(Object.entries(signingKeys||{}).map(([id,key])=>[keyId(id),derive(key)]));
 function verify(raw){return verifyEvercraftSession(raw,academyKeys)}
 function token(req){
  const fields=String(req.headers.cookie||"").split(";").map(x=>x.trim()).filter(x=>x.startsWith(name+"="));
  if(fields.length!==1)return "";
  try{return decodeURIComponent(fields[0].slice(name.length+1))}catch{return ""}
 }
 const routes=new Map();
 if(enabled&&typeof research==="function")routes.set("research",{scope:RESEARCH_SCOPE,handler:research,limit:12288});
 if(contributionEnabled&&typeof contribute==="function")routes.set("contribution",{scope:CONTRIBUTION_SCOPE,handler:contribute,limit:65536});
 function grantFor(session,scope){
  const grant=authorizeEvercraftHome(passport,session,{scope});
  if(!grant.grant_id)throw Error("participant_grant_required");
  return grant;
 }
 function availableScopes(session){return [...routes.values()].map(r=>r.scope).filter(scope=>{try{grantFor(session,scope);return true}catch{return false}})}
 function authorize(req,scope){
  const raw=token(req);if(!raw)throw Error("session_required");
  const session=verify(raw);
  identity.assertSessionActive(session);
  const scopes=availableScopes(session);
  if(!scopes.length)throw Error("participant_grant_required");
  const selected=scope||scopes[0];
  if(!scopes.includes(selected))throw Error("participant_scope_required");
  const grant=grantFor(session,selected);
  return {ok:true,mode:"passport",scope:selected,scopes,subject:session.subject_ref,grant_id:grant.grant_id,session_id:session.session_id,issued_at:session.issued_at,expires_at:session.expires_at};
 }
 function sessionResponse(res,body,setCookie){
  res.writeHead(200,{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff","x-frame-options":"DENY","referrer-policy":"no-referrer","set-cookie":setCookie});
  res.end(JSON.stringify(body));
 }
 return async({req,res,url})=>{
  if(!url.pathname.startsWith("/api/academy/"))return false;
  const send=(status,body)=>{respond(res,status,body);return true};
  const route=url.pathname.slice("/api/academy/".length);
  if(route==="workspace"){
   if(req.method!=="GET"&&req.method!=="HEAD")return send(405,deny("method_not_allowed"));
   serveAcademyResearchWorkspace(res,{enabled:routes.has("research")&&Boolean(identity)&&Boolean(passport),head:req.method==="HEAD"});return true;
  }
  if(!routes.size||!identity||!passport)return send(503,deny("research_pilot_not_enabled"));
  if(!["login","session","logout","research","contribution"].includes(route))return send(404,deny("not_found"));
  const action=routes.get(route);
  if(["research","contribution"].includes(route)&&!action)return send(503,deny("participant_action_not_enabled"));
  if(req.method!==(route==="session"?"GET":"POST"))return send(405,deny("method_not_allowed"));
  if(req.method==="POST"&&(req.headers.origin!==origin||!/^application\/json(?:;|$)/i.test(req.headers["content-type"]||"")))return send(403,deny("same_origin_json_required"));
  if(route==="login"){
   try{
    const body=await readBody(req,4096);
    if(!body||Object.keys(body).length!==2||typeof body.login!=="string"||typeof body.password!=="string"||body.login.length>160||body.password.length>1024)throw Error("invalid_login");
    const key=body.login.trim().toLowerCase();
    // An additional global limiter prevents rotating usernames from bypassing the pilot login limit.
    limiter.assertAllowed("academy-global");limiter.assertAllowed("academy:"+key);
    let auth;
    try{
     auth=identity.authenticatePassword({login:body.login,password:body.password});
     if(!availableScopes(auth).length)throw Error("participant_grant_required");
    }catch{
     limiter.recordFailure("academy-global");limiter.recordFailure("academy:"+key);throw Error("login_denied");
    }
    const issued=identity.issueSession(auth,{signingSecret:derive(identitySecret),signingKeyId:keyId(identityKeyId),ttlSeconds:1800});
    limiter.recordSuccess("academy:"+key);
    sessionResponse(res,{ok:true,state:"authenticated",expires_at:issued.session.expires_at},cookie(issued.token,1800));return true;
   }catch(e){return send(e?.message==="identity_login_rate_limited"?429:401,deny("login_denied"))}
  }
  if(route==="logout"){
   try{const raw=token(req);if(raw){const s=verify(raw);identity.revokeSession({sessionId:s.session_id,subjectRef:s.subject_ref,reason:"academy_signed_out"})}}catch{}
   sessionResponse(res,{ok:true,state:"signed_out"},cookie("",0));return true;
  }
  let session;
  try{session=authorize(req,action?.scope)}catch{return send(401,deny("participant_session_required"))}
  if(route==="session")return send(200,{ok:true,state:"authenticated",expires_at:session.expires_at,scope:session.scope,scopes:session.scopes});
  try{
   const request=await readBody(req,action.limit);
   // Recheck revocation and grant immediately before admission. Systemia must also
   // enforce current grant and reservation at dispatch, not trust client data.
   session=authorize(req,action.scope);
   const result=await action.handler({session,request});
   try{const current=authorize(req,action.scope);if(current.grant_id!==session.grant_id||current.session_id!==session.session_id)throw Error("session_changed")}catch{return send(401,deny("participant_session_required"))}
   return send(result.ok?200:409,result);
  }catch{return send(400,deny("participant_request_failed"))}
 };
}
