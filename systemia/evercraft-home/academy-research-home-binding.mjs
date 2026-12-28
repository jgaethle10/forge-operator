// Trusted supervisor wiring only. No public registration, capacity creation,
// spend, environment-only activation or new scheduler.
import fs from "node:fs";
import path from "node:path";
import {EvercraftIdentity} from "../identity/identity.mjs";
import {EvercraftExecutionGate} from "../execution-gate/gate.mjs";
import {createAcademyExecutionAdmission,ACADEMY_RESEARCH_DISPATCHER} from "./academy-execution-admission.mjs";
const hashRef=x=>typeof x==="string"&&/^sha256:[a-f0-9]{64}$/.test(x);
const overlaps=(a,b)=>a===b||a.startsWith(b+path.sep)||b.startsWith(a+path.sep);
function privateDir(value,repoRoot){
 if(typeof value!=="string"||!path.isAbsolute(value))throw Error("academy_research_private_state_required");
 const dir=path.resolve(value),st=fs.lstatSync(dir);
 if(fs.realpathSync(dir)!==dir||!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o077)!==0)
  throw Error("academy_research_private_state_required");
 if(overlaps(dir,repoRoot))throw Error("academy_research_state_overlaps_source");
 return dir;
}
export function bindAcademyResearchHome({identity,passportStateDir,repoRoot,config,ownerSubjectRef,ravenReceiptDir="",contributionStateDirs=[]}={}){
 if(!(identity instanceof EvercraftIdentity)||!config||typeof config.reserveLocal!=="function"||
    typeof repoRoot!=="string"||!path.isAbsolute(repoRoot)||typeof ownerSubjectRef!=="string"||!ownerSubjectRef)
  throw Error("academy_research_supervisor_required");
 const source=fs.realpathSync(repoRoot);
 const roots=[identity.stateDir,passportStateDir,config.gateStateDir,config.meterStateDir,config.receiptDir].map(d=>privateDir(d,source));
 for(let i=0;i<roots.length;i++)for(let j=i+1;j<roots.length;j++)
  if(overlaps(roots[i],roots[j]))throw Error("academy_research_state_overlap");
 // Existing owner receipts may intentionally be nested inside identity state;
 // they must never overlap the new research-specific roots.
 for(const other of [ravenReceiptDir,...contributionStateDirs].filter(Boolean)){
  if(typeof other!=="string"||!path.isAbsolute(other))throw Error("academy_research_private_state_required");
  for(const root of roots.slice(2))if(overlaps(root,path.resolve(other)))throw Error("academy_research_state_overlap");
 }
 const route=config.routeLedgerPath;
 if(typeof route!=="string"||!path.isAbsolute(route))throw Error("academy_research_route_ledger_required");
 const st=fs.lstatSync(route);
 if(!st.isFile()||fs.realpathSync(route)!==path.resolve(route)||st.uid!==process.getuid()||(st.mode&0o022)!==0)
  throw Error("academy_research_route_ledger_required");
 const ledger=JSON.parse(fs.readFileSync(route,"utf8"));
 const matches=Array.isArray(ledger.products)?ledger.products.filter(x=>x.slug===ACADEMY_RESEARCH_DISPATCHER):[];
 if(!String(ledger.schema||"").startsWith("evercraft.direct-door-readiness.")||matches.length!==1||
    matches[0].preferred_route?.registered_dispatcher!==ACADEMY_RESEARCH_DISPATCHER)
  throw Error("academy_research_registered_route_required");
 const gate=new EvercraftExecutionGate({stateDir:roots[2],passportStateDir:roots[1],meterStateDir:roots[3],routeLedgerPath:route});
 const admit=createAcademyExecutionAdmission({gate,reserveLocal:config.reserveLocal,assertSessionActive:async s=>{
  try{
   const participant=identity.getSubject(s.subject);
   return s.subject!==ownerSubjectRef&&/^user:academy:[a-f0-9]{64}$/.test(s.subject)&&
    participant?.status==="active"&&hashRef(participant.enrollment_authority_receipt_ref)&&
    hashRef(participant.enrollment_consent_receipt_ref)&&identity.subjectForLogin(participant.login)?.subject_ref===s.subject&&
    Date.parse(s.expires_at)>Date.now()&&identity.assertSessionActive({subject_ref:s.subject,session_id:s.session_id,issued_at:s.issued_at}).active===true;
  }catch{return false}
 }});
 return {admit,receiptDir:roots[4]};
}
