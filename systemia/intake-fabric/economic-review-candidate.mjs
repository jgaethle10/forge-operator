// Review-only projection for synthetic economic receipts. No transport, scheduler,
// approval, financial posting, or public Hudson publishing. Caller is responsible
// for private custody and independent current-state review.
import { createHash } from 'node:crypto';
const hex=(x,n=64)=>typeof x==='string'&&new RegExp('^[a-f0-9]{'+n+'}$').test(x);
const token=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(x);
const safeInt=x=>Number.isSafeInteger(x)&&x>=0;
const sha=x=>createHash('sha256').update(x,'utf8').digest('hex');
function exact(x,keys){
  if(!x||typeof x!=='object'||Array.isArray(x)||Object.getPrototypeOf(x)!==Object.prototype||
     Object.keys(x).length!==keys.split(' ').length||keys.split(' ').some(k=>!Object.hasOwn(x,k))) throw Error('economic_receipt_shape');
}
function canonical(x){
  if(x===null||typeof x==='boolean'||safeInt(x))return JSON.stringify(x);
  if(typeof x==='string'&&/^[\x20-\x7e]*$/.test(x))return JSON.stringify(x);
  if(Array.isArray(x))return '['+x.map(canonical).join(',')+']';
  if(x&&Object.getPrototypeOf(x)===Object.prototype)return '{'+Object.keys(x).sort().map(k=>canonical(k)+':'+canonical(x[k])).join(',')+'}';
  throw Error('economic_receipt_encoding');
}
export function projectEconomicReview({receipt,adapterActorRef,receivedAt}={}){
  exact(receipt,'schema portfolio policy_digest request observed sequence previous_hash heads issues status payment_authorized simulation_only decision_hash');
  if(receipt.schema!=='next-dollar.portfolio-admission.v30'||!token(receipt.portfolio)||!token(receipt.request)||
    !hex(receipt.policy_digest)||!safeInt(receipt.observed)||!safeInt(receipt.sequence)||receipt.sequence<1||
    (receipt.sequence===1?receipt.previous_hash!=='GENESIS':!hex(receipt.previous_hash))||
    !hex(receipt.decision_hash)||receipt.payment_authorized!==false||receipt.simulation_only!==true||
    !['REVIEW_REQUIRED','HOLD'].includes(receipt.status))throw Error('economic_receipt_policy');
  const heads=receipt.heads;
  if(!heads||Object.getPrototypeOf(heads)!==Object.prototype||Object.keys(heads).length>1000||
     !Array.isArray(receipt.issues)||receipt.issues.length>1000||receipt.issues.some(x=>typeof x!=='string'||x.length>256||!/^[\x20-\x7e]+$/.test(x)))throw Error('economic_receipt_bounds');
  for(const [scope,h] of Object.entries(heads)){
    exact(h,'epoch revision revision_hash status');
    if(!token(scope)||!hex(h.epoch,32)||!safeInt(h.revision)||h.revision<1||!hex(h.revision_hash)||
      !['REVIEW_REQUIRED','HOLD'].includes(h.status))throw Error('economic_head_policy');
  }
  if(receipt.status==='REVIEW_REQUIRED'&&(!Object.keys(heads).length||receipt.issues.length||Object.values(heads).some(h=>h.status!=='REVIEW_REQUIRED')))throw Error('economic_review_inconsistent');
  const {decision_hash,...body}=receipt;
  if(sha(canonical(body))!==decision_hash)throw Error('economic_receipt_digest');
  if(!token(adapterActorRef)||typeof receivedAt!=='string'||!Number.isFinite(Date.parse(receivedAt)))throw Error('economic_adapter_context');
  // Same portfolio and sequence bind to the same event identity; an alternative
  // digest conflicts with the Intake Fabric replay binding instead of duplicating.
  const event='economic-review:'+sha(receipt.portfolio)+':'+receipt.sequence;
  return {
    idempotency_key:event,adapter_actor_ref:adapterActorRef,source_type:'agent',
    source_ref:'economic-review:synthetic-v30',external_event_id:event,
    source_trust_state:'untrusted_external',
    content_ref:'private-economic-review:sha256:'+decision_hash,
    content_fingerprint:'sha256:'+decision_hash,
    intent_excerpt:'Synthetic historical economic review: '+receipt.status+'. Review evidence only; not current approval, payment, or execution authority.',
    requested_capability_hints:['private-economic-review'],
    claimed_priority:'normal',attachments:[],
    adapter_risk_flags:['synthetic_evidence_only'],
    received_at:new Date(receivedAt).toISOString()
  };
}
