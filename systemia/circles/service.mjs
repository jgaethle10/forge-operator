// Server-only composition boundary. The host supplies its authoritative session resolver
// and live EvercraftPassport instance; neither is derived from client payload.
import {CirclesJournal} from './journal.mjs';
const PRODUCT='evercraft-circles';
function check(ok,code){if(!ok)throw Error(code);}
export function createCirclesService({store,passport,resolveSession,now=()=>new Date().toISOString()}={}){
 check(store&&typeof store.transact==='function','trusted_store_required');
 check(passport&&typeof passport.authorize==='function','passport_required');
 check(typeof resolveSession==='function','session_resolver_required');
 return Object.freeze({
  execute(serverSession,request){
   check(request&&typeof request==='object'&&!Array.isArray(request),'request_invalid');
   check(Object.keys(request).every(k=>['operation','input'].includes(k)),'unexpected_request_field');
   const session=resolveSession(serverSession);
   check(session&&session.verified===true&&typeof session.subject_ref==='string'&&
    typeof session.expires_at==='string','verified_session_required');
   const at=now();
   check(Number.isFinite(Date.parse(at))&&Date.parse(session.expires_at)>Date.parse(at),'session_expired');
   const principal=session.subject_ref;
   const journal=new CirclesJournal({store,now,authorize:({principal:actor,scope,resource})=>{
    if(actor!==principal)return false;
    const current=now();
    if(!(Date.parse(session.expires_at)>Date.parse(current)))return false;
    const decision=passport.authorize({subject_ref:principal,product:PRODUCT,scope,resource_ref:resource,at:current});
    return decision?.schema==='evercraft.passport.authorization-decision.v1'&&decision.decision==='allow'&&
      decision.subject_ref===principal&&decision.product===PRODUCT&&decision.scope===scope&&
      decision.resource_ref===resource&&typeof decision.grant_id==='string'&&decision.grant_id.length>0&&
      decision.mutation_performed===false;
   }});
   return journal.execute(principal,request.operation,request.input??{});
  }
 });
}
