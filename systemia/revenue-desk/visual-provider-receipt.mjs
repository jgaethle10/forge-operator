// Independently reconcile an exact provider message. GET only, no send,
// automatic retry, Passport mutation, or delivery claim.
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {verifyMailbox} from './owned-gmail-binding.mjs';
const here=path.dirname(fileURLToPath(import.meta.url));
const fail=reason=>{throw Error(reason)};
const sha=b=>'sha256:'+createHash('sha256').update(b).digest('hex');
const digest=x=>typeof x==='string'&&/^sha256:[a-f0-9]{64}$/.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,256}$/.test(x);
const cap=6*1024*1024;
function verify(raw,image,{sender,recipient,subject,body,alt}){
 const script="import sys,json,base64; sys.path.insert(0,sys.argv[1]); from visual_message_package import verify_visual_package; d=json.load(sys.stdin); print(json.dumps(verify_visual_package(base64.b64decode(d['raw']),d['sender'],d['recipient'],d['subject'],d['body'],base64.b64decode(d['image']),d['alt'])))";
 const p=spawnSync('python3',['-I','-c',script,here],{input:JSON.stringify({raw:raw.toString('base64'),image:image.toString('base64'),sender,recipient,subject,body,alt}),encoding:'utf8',timeout:10000,maxBuffer:16384});
 if(p.error||p.status!==0)fail('receipt_mime_hold');
 let proof;try{proof=JSON.parse(p.stdout)}catch{fail('receipt_mime_hold')}
 if(proof?.mime_verified!==true||proof.mime_sha256!==sha(raw)||proof.visual_sha256!==sha(image)||proof.message_sha256!==sha(subject+'\n\n'+body)||proof.send_authority!==false)fail('receipt_mime_hold');
 return proof;
}
async function get(url,token,fetchImpl){
 const r=await fetchImpl(url,{method:'GET',headers:{Authorization:'Bearer '+token,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!r.ok||!r.body)fail('receipt_provider_hold');
 const reader=r.body.getReader(),chunks=[];let n=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>cap)fail('receipt_size_hold');chunks.push(Buffer.from(value));}}finally{await reader.cancel()}
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{fail('receipt_json_hold')}
}
/**
 * Intent and raw package must come from the existing trusted private
 * reservation/dispatch custody, never from a provider response or a buyer.
 * This helper does not authenticate that custody, consume a permit, or
 * prove that an outbound operation was authorized. Its result is evidence only.
 */
export async function reconcileVisualProviderReceipt({accessToken,mailbox,intent,raw,image,sender,recipient,subject,body,alt,fetchImpl=globalThis.fetch,now=Date.now()}={}){
 if(typeof accessToken!=='string'||accessToken.length<16||typeof mailbox!=='string'||mailbox!==sender||!intent||intent.schema!=='evercraft.revenue.visual-provider-intent.v1'||!/^outreach_[0-9a-f-]{36}$/i.test(intent.reservation_id??'')||!id(intent.provider_message_id)||!['message_fingerprint','mime_fingerprint','visual_fingerprint'].every(k=>digest(intent[k])))fail('receipt_input_hold');
 const started=Date.parse(intent.attempted_at);
 if(!Number.isSafeInteger(now)||!Number.isFinite(started)||started>now||now-started>86400000)fail('receipt_time_hold');
 if(!Buffer.isBuffer(raw)||!raw.length||raw.length>4*1024*1024||!Buffer.isBuffer(image)||image.length<32||image.length>1048576||typeof subject!=='string'||typeof body!=='string'||sha(raw)!==intent.mime_fingerprint||sha(image)!==intent.visual_fingerprint||sha(subject+'\n\n'+body)!==intent.message_fingerprint)fail('receipt_intent_fingerprint_hold');
 const approved=verify(raw,image,{sender,recipient,subject,body,alt});
 await verifyMailbox(accessToken,mailbox,fetchImpl);
 const url='https://gmail.googleapis.com/gmail/v1/users/me/messages/'+encodeURIComponent(intent.provider_message_id)+'?format=raw';
 const row=await get(url,accessToken,fetchImpl);
 if(row?.id!==intent.provider_message_id||!Array.isArray(row.labelIds)||!row.labelIds.includes('SENT')||row.labelIds.some(x=>['DRAFT','TRASH','SPAM'].includes(x)))fail('receipt_provider_identity_hold');
 const t=Number(row.internalDate);
 if(typeof row.internalDate!=='string'||!/^\d{1,16}$/.test(row.internalDate)||!Number.isSafeInteger(t)||t<Math.floor(started/1000)*1000||t>now+60000)fail('receipt_provider_time_hold');
 if(typeof row.raw!=='string'||row.raw.length>5592408||!/^[A-Za-z0-9_-]+={0,2}$/.test(row.raw))fail('receipt_provider_raw_hold');
 const received=Buffer.from(row.raw,'base64url');
 if(received.length>4*1024*1024||received.toString('base64url')!==row.raw.replace(/=+$/,''))fail('receipt_provider_raw_hold');
 // Gmail may add Date, Message-ID, Received and other transport headers.
 // Reverify the semantic package and retain both distinct raw hashes.
 const observed=verify(received,image,{sender,recipient,subject,body,alt});
 if(observed.message_sha256!==approved.message_sha256||observed.visual_sha256!==approved.visual_sha256)fail('receipt_content_hold');
 return {schema:'evercraft.revenue.visual-provider-receipt.v1',reservation_id:intent.reservation_id,provider_message_id:row.id,provider_recorded_at:new Date(t).toISOString(),approved_mime_sha256:approved.mime_sha256,provider_mime_sha256:observed.mime_sha256,message_sha256:observed.message_sha256,visual_sha256:observed.visual_sha256,provider_sent_verified:true,semantic_mime_verified:true,delivery_verified:false,mobile_render_verified:false,permit_consumed:false,provider_write_performed:false,automatic_retry:false,dispatch_authorized:false};
}
