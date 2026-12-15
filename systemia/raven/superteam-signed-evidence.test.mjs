import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign, createHash } from "node:crypto";
import { REQUIRED_PROOFS } from "./superteam-commissioning.mjs";
import { commissioningSignedPayload, reviewSignedCommissioning } from "./superteam-signed-evidence.mjs";
const revision="a".repeat(40);
function fixture(){
 const {publicKey,privateKey}=generateKeyPairSync("ed25519");
 const snapshot={trustEpoch:"lab-1",revokedRefs:[],issuers:[{id:"operator-verifier",active:true,proof_kinds:[...REQUIRED_PROOFS],public_key_pem:publicKey.export({type:"spki",format:"pem"})}],records:[]};
 const refs={};
 for(const k of REQUIRED_PROOFS){
  const body={agent_id:"raven",revision,proof_kind:k,verification_state:"independently_verified",outcome:"pass",revoked:false,synthetic:false,observed_at_ms:100,expires_at_ms:300,evidence_sha256:"sha256:"+"b".repeat(64),issuer_id:"operator-verifier",trust_epoch:"lab-1"};
  const payload=commissioningSignedPayload(body);
  const receipt_hash="sha256:"+createHash("sha256").update(payload).digest("hex");
  snapshot.records.push({body,receipt_hash,signature:sign(null,Buffer.from(payload),privateKey).toString("base64")});refs[k]=receipt_hash;
 }
 return {registry:{agents:[{id:"raven",required_dna:["sentinel","juniper"]}]},agentId:"raven",revision,receiptRefs:refs,trustSnapshot:snapshot,now:200};
}
test("signed fixture permits review only, not activation",()=>{const r=reviewSignedCommissioning(fixture());assert.equal(r.state,"eligible_for_operator_review");assert.equal(r.execution_authorized,false);});
for(const [name,mutate] of [
 ["tampered payload",a=>{a.trustSnapshot.records[0].body.evidence_sha256="sha256:"+"c".repeat(64)}],
 ["bad signature",a=>{a.trustSnapshot.records[0].signature=Buffer.alloc(64).toString("base64")}],
 ["revoked ref",a=>{a.trustSnapshot.revokedRefs.push(a.trustSnapshot.records[0].receipt_hash)}],
 ["rotated epoch",a=>{a.trustSnapshot.trustEpoch="lab-2"}],
 ["issuer scope",a=>{a.trustSnapshot.issuers[0].proof_kinds=["bounded_cost"]}],
 ["unknown issuer",a=>{a.trustSnapshot.issuers[0].id="other"}],
 ["missing trust",a=>{delete a.trustSnapshot}],
 ["missing revocation snapshot",a=>{delete a.trustSnapshot.revokedRefs}],
 ["duplicate record",a=>{a.trustSnapshot.records.push(a.trustSnapshot.records[0])}],
 ["expired proof",a=>{a.now=300}],
 ["wrong revision",a=>{a.revision="b".repeat(40)}],
 ["extra unsigned field",a=>{a.trustSnapshot.records[0].body.extra=true}],
 ["disabled issuer",a=>{a.trustSnapshot.issuers[0].active=false}],
 ["aliased issuer key",a=>{a.trustSnapshot.issuers.push({...a.trustSnapshot.issuers[0],id:"other"})}]
]) test(name+" holds",()=>{const a=fixture();mutate(a);assert.equal(reviewSignedCommissioning(a).state,"held");});
