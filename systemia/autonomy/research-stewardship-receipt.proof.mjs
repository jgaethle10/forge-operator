import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {stewardshipReceiptBytes,verifyStewardshipReceipt} from './research-stewardship-receipt.mjs';
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const other=generateKeyPairSync('ed25519');
const sample=()=>{
  const mission={id:'synthetic',owner:'owner',scope_digest:'scope',risk:'R2',action:'research',stop_work:false,compute_budget:10,compute_used:2,compute_requested:3};
  const decision={policy:'ESHS-001-v1',mission_id:'synthetic',owner:'owner',scope_digest:'scope',risk:'R2',action:'research',stop_work:false,issued_at:900,expires_at:1100,receipt_ref:'receipt',data_rights:'cleared',ip_rights:'cleared',safety:'cleared',external_review:'cleared_or_not_required',human_review:'verified',independent_review:'verified',independent_validation:'verified',release_review:'verified',deployment_review:'verified',rollback_plan:'verified',access_plan:'verified'};
  const receipt={key_id:'key',nonce:'nonce',reservation_ref:'reservation',signature:''};
  receipt.signature=sign(null,stewardshipReceiptBytes(mission,decision,receipt),privateKey).toString('base64url');
  const trusted={now:1000,observed_at:900,key_id:'key',expected_nonce:'nonce',expected_reservation_ref:'reservation',expected_receipt_ref:'receipt',key_status:'active',receipt_status:'unrevoked',nonce_status:'unused',reservation_status:'reserved',public_key_pem:publicKey.export({type:'spki',format:'pem'})};
  return {mission,decision,receipt,trusted};
};
const cases=[
 ['valid',x=>{},'signature_verified'],
 ['mission tamper',x=>{x.mission.action='deploy'},'hold'],
 ['decision tamper',x=>{x.decision.independent_review='unknown'},'hold'],
 ['budget tamper',x=>{x.mission.compute_requested=1},'hold'],
 ['extra field',x=>{x.mission.extra=true},'hold'],
 ['missing field',x=>{delete x.decision.release_review},'hold'],
 ['fractional budget',x=>{x.mission.compute_budget=1.2},'hold'],
 ['unsafe integer',x=>{x.mission.compute_budget=Number.MAX_SAFE_INTEGER+1},'hold'],
 ['wrong key',x=>{x.trusted.public_key_pem=other.publicKey.export({type:'spki',format:'pem'})},'hold'],
 ['revoked key',x=>{x.trusted.key_status='revoked'},'hold'],
 ['revoked receipt',x=>{x.trusted.receipt_status='revoked'},'hold'],
 ['used nonce',x=>{x.trusted.nonce_status='used'},'hold'],
 ['wrong nonce',x=>{x.trusted.expected_nonce='other'},'hold'],
 ['released reservation',x=>{x.trusted.reservation_status='released'},'hold'],
 ['wrong reservation',x=>{x.trusted.expected_reservation_ref='other'},'hold'],
 ['wrong receipt',x=>{x.trusted.expected_receipt_ref='other'},'hold'],
 ['missing trust',x=>{x.trusted=null},'hold'],
 ['expired',x=>{x.trusted.now=1100},'hold'],
 ['future trust',x=>{x.trusted.observed_at=1001},'hold'],
 ['stale trust',x=>{x.trusted.now=301000;x.trusted.observed_at=0},'hold'],
 ['malformed signature',x=>{x.receipt.signature='bad'},'hold'],
 ['reordered fields',x=>{x.mission=Object.fromEntries(Object.entries(x.mission).reverse())},'signature_verified'],
 ['getter',x=>{Object.defineProperty(x.mission,'owner',{get:()=> 'owner'})},'hold'],
 ['missing trust status',x=>{delete x.trusted.receipt_status},'hold']
];
for(const [name,mutate,status] of cases){const x=sample();mutate(x);const r=verifyStewardshipReceipt(x,x.trusted);assert.equal(r.status,status,name);assert.equal(r.execution_authorized,false,name);assert.equal(JSON.stringify(r).includes('synthetic'),false,name);}
for(const invalid of [null,undefined,42,{}]){const r=verifyStewardshipReceipt(invalid,undefined);assert.equal(r.status,'hold');assert.equal(r.execution_authorized,false);}
console.log(`${cases.length+4}/${cases.length+4} receipt checks passed; execution authority always false`);
