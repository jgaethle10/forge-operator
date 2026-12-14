// Owned server-only journal adapter. Not an HTTP endpoint or identity provider.
import {randomUUID} from 'node:crypto';
import {EvercraftCirclesKernel} from './kernel.mjs';

const WRITES=Object.freeze({
 createCircle:['name','region','kind','profession','professionPolicy'],
 applyForSeat:['circleId','profession','reason'],
 reviewApplication:['applicationId','decision'],
 invite:['circleId','targetPrincipal','profession'],
 respondInvitation:['invitationId','accept'],
 setRosterVisibility:['circleId','visible'],
 setNetworkDiscovery:['circleId','enabled'],
 requestIntroduction:['circleId','recipientPrincipal','purpose'],
 respondIntroduction:['introductionId','accept'],
 proposeContribution:['circleId','counterparty','kind','summary','evidenceRef'],
 respondContribution:['contributionId','acknowledge']
});
const READS=Object.freeze({myCircles:[],roster:['circleId'],findMatches:['profession','scope','limit'],myIntroductions:['circleId'],myContributions:['circleId']});
const MAX_EVENTS=10000;
const schema='evercraft.circles.journal.v1';
const own=(object,key)=>Object.hasOwn(object,key);
function check(ok,error){if(!ok)throw Error(error);}
function payload(op,input){
 const keys=own(WRITES,op)?WRITES[op]:READS[op];
 check(keys&&input&&typeof input==='object'&&!Array.isArray(input),'operation_invalid');
 const out={};
 for(const [k,v] of Object.entries(input)){
  check(keys.includes(k),'unexpected_field');
  if(v===undefined)continue;
  check(typeof v==='string'&&v.length<=512||typeof v==='boolean'||Number.isSafeInteger(v),'field_invalid');
  out[k]=v;
 }
 return out;
}
function actorValid(actor){return typeof actor==='string'&&/^[A-Za-z0-9][A-Za-z0-9:_@.-]{2,159}$/.test(actor);}
function tapeValid(t){return Array.isArray(t)&&t.length<=16&&t.every(v=>typeof v==='string'&&v.length<=128);}
export class CirclesJournal {
 #store; #authorize; #now; #newId;
 constructor({store,authorize,now=()=>new Date().toISOString(),newId=()=>randomUUID()}={}){
  check(store&&typeof store.transact==='function','trusted_store_required');
  check(typeof authorize==='function','trusted_identity_required');
  this.#store=store;this.#authorize=authorize;this.#now=now;this.#newId=newId;
 }
 execute(actor,op,input={}){
  check(actorValid(actor),'principal_invalid');
  check(own(WRITES,op)||own(READS,op),'operation_invalid');
  const args=payload(op,input);
  return this.#store.transact(current=>{
   const journal=current??{schema,events:[]};
   check(journal.schema===schema&&Array.isArray(journal.events)&&journal.events.length<=MAX_EVENTS,'journal_invalid');
   let replay=null, ids=0, times=0, captured=null;
   const kernel=new EvercraftCirclesKernel({
    authorize:request=>replay?request.principal===replay.actor:this.#authorize(request)===true,
    now:()=>{
     if(replay){check(times<replay.times.length,'replay_clock_mismatch');return replay.times[times++];}
     check(captured,'clock_outside_transaction');const value=this.#now();captured.times.push(value);return value;
    },
    newId:()=>{
     if(replay){check(ids<replay.ids.length,'replay_id_mismatch');return replay.ids[ids++];}
     check(captured,'id_outside_transaction');const value=this.#newId();captured.ids.push(value);return value;
    }
   });
   for(const event of journal.events){
    check(event&&actorValid(event.actor)&&own(WRITES,event.op)&&tapeValid(event.ids)&&tapeValid(event.times),'journal_event_invalid');
    const recorded=payload(event.op,event.args);
    replay=event;ids=0;times=0;
    kernel[event.op](event.actor,recorded);
    check(ids===event.ids.length&&times===event.times.length,'replay_tape_mismatch');
    replay=null;
   }
   if(own(READS,op))return {result:kernel[op](actor,args)};
   check(journal.events.length<MAX_EVENTS,'journal_capacity_reached');
   captured={actor,op,args,ids:[],times:[]};
   const result=kernel[op](actor,args);
   check(tapeValid(captured.ids)&&tapeValid(captured.times),'journal_tape_invalid');
   return {next:{schema,events:[...journal.events,captured]},result};
  });
 }
}
