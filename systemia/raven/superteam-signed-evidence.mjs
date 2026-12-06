import { createHash, createPublicKey, verify } from "node:crypto";
import { REQUIRED_PROOFS, evaluateCommissioning } from "./superteam-commissioning.mjs";

// Trust configuration and signed records must be loaded by an authorized operator.
// This module does not enroll keys, fetch evidence, grant authority or activate agents.
const fields = Object.freeze(["agent_id","revision","proof_kind","verification_state","outcome","revoked","synthetic","observed_at_ms","expires_at_ms","evidence_sha256","issuer_id","trust_epoch"]);
const canonical = body => JSON.stringify(fields.map(k => body[k]));
const digest = value => "sha256:" + createHash("sha256").update(value).digest("hex");
const hash = v => typeof v === "string" && /^sha256:[a-f0-9]{64}$/.test(v);
const label = v => typeof v === "string" && /^[a-z0-9][a-z0-9._:-]{0,127}$/.test(v);
export function commissioningSignedPayload(body) {
  if (!body || Object.keys(body).length !== fields.length || !fields.every(k => Object.hasOwn(body,k))) throw Error("invalid_receipt_body");
  if (!label(body.agent_id) || !label(body.issuer_id) || !label(body.trust_epoch) ||
      !/^[a-f0-9]{40}$/.test(body.revision) || !REQUIRED_PROOFS.includes(body.proof_kind) ||
      body.verification_state !== "independently_verified" || body.outcome !== "pass" ||
      body.revoked !== false || body.synthetic !== false || !hash(body.evidence_sha256) ||
      !Number.isSafeInteger(body.observed_at_ms) || !Number.isSafeInteger(body.expires_at_ms)) throw Error("invalid_receipt_fields");
  return "evercraft.superteam.commissioning.receipt.v1\n" + canonical(body);
}
export function createCommissioningReceiptLookup({ issuers, records, trustEpoch, revokedRefs } = {}) {
  if (!Array.isArray(issuers) || !Array.isArray(records) || !Array.isArray(revokedRefs) || !label(trustEpoch) ||
      issuers.length > 128 || records.length > 4096 || revokedRefs.length > 4096 || !revokedRefs.every(hash)) throw Error("invalid_trust_snapshot");
  const trusted = new Map();
  const keyFingerprints = new Set();
  for (const i of issuers) {
    if (!label(i?.id) || trusted.has(i.id) || !Array.isArray(i.proof_kinds) || !i.proof_kinds.length ||
        !i.proof_kinds.every(k=>REQUIRED_PROOFS.includes(k)) || i.active !== true) throw Error("invalid_issuer");
    const key = createPublicKey(i.public_key_pem);
    if (key.asymmetricKeyType !== "ed25519") throw Error("invalid_issuer_key");
    const fingerprint = digest(key.export({type:"spki",format:"der"}));
    if (keyFingerprints.has(fingerprint)) throw Error("duplicate_issuer_key");
    keyFingerprints.add(fingerprint);
    trusted.set(i.id,{key,kinds:new Set(i.proof_kinds)});
  }
  const revoked = new Set(revokedRefs);
  const accepted = new Map();
  const seen = new Set();
  for (const r of records) {
    if (!hash(r?.receipt_hash) || seen.has(r.receipt_hash)) throw Error("invalid_or_duplicate_receipt_ref");
    seen.add(r.receipt_hash);
    try {
      const body = r.body;
      const payload = commissioningSignedPayload(body);
      const issuer = trusted.get(body.issuer_id);
      if (!issuer || body.trust_epoch !== trustEpoch || body.issuer_id === body.agent_id ||
          !issuer.kinds.has(body.proof_kind) || revoked.has(r.receipt_hash) ||
          digest(payload) !== r.receipt_hash || typeof r.signature !== "string" ||
          !/^[A-Za-z0-9+/]{86}==$/.test(r.signature) ||
          !verify(null,Buffer.from(payload),issuer.key,Buffer.from(r.signature,"base64"))) continue;
      accepted.set(r.receipt_hash,Object.freeze({...body,receipt_hash:r.receipt_hash}));
    } catch { /* malformed evidence never becomes accepted evidence */ }
  }
  return ref => accepted.get(ref) ?? null;
}
export function reviewSignedCommissioning({registry,agentId,revision,receiptRefs,trustSnapshot,now} = {}) {
  let lookup;
  try { lookup=createCommissioningReceiptLookup(trustSnapshot); } catch { lookup=undefined; }
  return evaluateCommissioning({registry,agentId,revision,receiptRefs,lookupVerifiedReceipt:lookup,now});
}
