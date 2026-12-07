// Source-only ESHS-003 receipt verifier. No dispatch, replay consumption or lease grant.
import {createHash, createPublicKey, verify} from 'node:crypto';
const missionKeys = ['id','owner','scope_digest','risk','action','stop_work','compute_budget','compute_used','compute_requested'];
const decisionKeys = ['policy','mission_id','owner','scope_digest','risk','action','stop_work','issued_at','expires_at','receipt_ref','data_rights','ip_rights','safety','external_review','human_review','independent_review','independent_validation','release_review','deployment_review','rollback_plan','access_plan'];
const receiptKeys = ['key_id','nonce','reservation_ref','signature'];
const exact = (o, keys) => o !== null && typeof o === 'object' && Object.getPrototypeOf(o) === Object.prototype && Reflect.ownKeys(o).length === keys.length && keys.every(k => Object.hasOwn(o,k) && Object.getOwnPropertyDescriptor(o,k)?.get === undefined && Object.getOwnPropertyDescriptor(o,k)?.set === undefined);
const token = x => typeof x === 'string' && /^[A-Za-z0-9_.:-]{1,256}$/.test(x);
const integer = x => Number.isSafeInteger(x) && x >= 0;
const scalar = x => typeof x === 'boolean' || (typeof x === 'string' && x.length > 0 && x.length <= 512) || integer(x);
export function stewardshipReceiptBytes(mission, decision, receipt) {
  if (!exact(mission,missionKeys) || !exact(decision,decisionKeys) || !exact(receipt,receiptKeys)) throw Error('invalid_shape');
  if (![...missionKeys.map(k=>mission[k]),...decisionKeys.map(k=>decision[k])].every(scalar)) throw Error('invalid_scalar');
  if (![receipt.key_id,receipt.nonce,receipt.reservation_ref,decision.receipt_ref].every(token)) throw Error('invalid_receipt');
  if (![mission.compute_budget,mission.compute_used,mission.compute_requested,decision.issued_at,decision.expires_at].every(integer)) throw Error('invalid_integer');
  return Buffer.from(JSON.stringify(['evercraft.eshs.receipt.v1',missionKeys.map(k=>mission[k]),decisionKeys.map(k=>decision[k]),receipt.key_id,receipt.nonce,receipt.reservation_ref]),'utf8');
}
export function verifyStewardshipReceipt(input, trusted) {
  const hold = reason => Object.freeze({status:'hold',reason,execution_authorized:false});
  try {
    if (!input || typeof input !== 'object') return hold('invalid_request');
    const {mission,decision,receipt} = input;
    const bytes = stewardshipReceiptBytes(mission,decision,receipt);
    // trusted must come from the authenticated existing authority, never the requester.
    if (!trusted || !integer(trusted.now) || !integer(trusted.observed_at) || trusted.observed_at > trusted.now || trusted.now-trusted.observed_at > 300000) return hold('trust_state_stale');
    if (decision.policy !== 'ESHS-001-v1' || decision.issued_at > trusted.now || decision.expires_at <= trusted.now || decision.expires_at <= decision.issued_at) return hold('decision_time_or_policy');
    if (receipt.key_id !== trusted.key_id || receipt.nonce !== trusted.expected_nonce || receipt.reservation_ref !== trusted.expected_reservation_ref || decision.receipt_ref !== trusted.expected_receipt_ref) return hold('authority_binding_mismatch');
    if (trusted.key_status !== 'active' || trusted.receipt_status !== 'unrevoked' || trusted.nonce_status !== 'unused' || trusted.reservation_status !== 'reserved') return hold('authority_state_hold');
    if (typeof receipt.signature !== 'string' || !/^[A-Za-z0-9_-]{86}$/.test(receipt.signature)) return hold('invalid_signature');
    const signature = Buffer.from(receipt.signature,'base64url');
    if (signature.length !== 64 || signature.toString('base64url') !== receipt.signature) return hold('invalid_signature');
    const key = createPublicKey(trusted.public_key_pem);
    if (key.asymmetricKeyType !== 'ed25519' || !verify(null,bytes,key,signature)) return hold('invalid_signature');
    return Object.freeze({status:'signature_verified',reason:'receipt_matches_trusted_snapshot',execution_authorized:false,receipt_digest:createHash('sha256').update(bytes).digest('hex')});
  } catch { return hold('verification_error'); }
}
