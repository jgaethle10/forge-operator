// FindMyPart: first-party, consented customer part inquiry.
// This endpoint cannot charge, create a hunt order, or authorize agent work.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {PILOT_BODY_LIMIT,pilotAuthorized,parsePilotPhotos,normalizePilotPhoto} from '../findmypart/pilot-photo-intake.mjs';
import {createNotificationClient} from '../notification-fabric/client.mjs';

const ORIGIN='https://fabric.systemiacommandcenters.com';
const EMAIL=/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const REF=/^FMP-[A-F0-9]{24}$/;
function sanitize(value,max){
 if(typeof value!=='string'||value.length>max)return null;
 return value.normalize('NFKC').replace(/[\u0000-\u001f\u007f]/g,' ').trim();
}
export function validateFindMyPartInquiry(data){
 if(!data||typeof data!=='object'||Array.isArray(data))return {error:'invalid_input'};
 if(data.website)return {honeypot:true};
 const description=sanitize(data.part_description,1200);
 const equipment=sanitize(data.equipment_context,240);
 const email=sanitize(data.email,200)?.toLowerCase();
 if(!description||description.length<10||!equipment||equipment.length<4||!email||!EMAIL.test(email))return {error:'missing_part_or_contact_details'};
 if(data.consent!==true)return {error:'consent_required'};
 return {value:{part_description:description,equipment_context:equipment,email,consent:true}};
}
function send(res,status,value){
 const body=Buffer.from(JSON.stringify(value));
 res.writeHead(status,{'content-type':'application/json; charset=utf-8','content-length':body.length,
   'cache-control':'no-store','x-content-type-options':'nosniff','vary':'origin',
   'access-control-allow-origin':ORIGIN,'access-control-allow-methods':'POST, OPTIONS',
   'access-control-allow-headers':'content-type, x-fmp-pilot-token'});
 res.end(body);
}
function safeFolder(directory){
 fs.mkdirSync(directory,{recursive:true,mode:0o700});
 const stats=fs.lstatSync(directory);
 if(!stats.isDirectory()||stats.isSymbolicLink()||(stats.mode&0o077)!==0)throw Error('findmypart_private_directory_not_safe');
}
function encryptionKey(value){
 const secret=Buffer.isBuffer(value)?Buffer.from(value):Buffer.from(String(value||''),'base64');
 if(secret.length!==32)throw Error('findmypart_encryption_key_unavailable');
 return secret;
}
function encrypt(text,key){
 const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
 const data=Buffer.concat([cipher.update(text,'utf8'),cipher.final()]);
 return JSON.stringify({v:1,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:data.toString('base64')})+'\n';
}
function createFile(folder,filename,contents){
 const target=path.join(folder,filename),fd=fs.openSync(target,'wx',0o600);
 try{fs.writeFileSync(fd,contents);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
// Operator-only local reading. Never expose this function through a public HTTP route.
// An owner must have file permissions AND the encryption secret.
export function readFindMyPartPrivateInquiry({
 storeDir=process.env.EVERCRAFT_FINDMYPART_LEADS_DIR||path.join(os.homedir(),'.local','state','evercraft','findmypart-leads'),
 key=process.env.EVERCRAFT_FINDMYPART_INTAKE_KEY_B64||'',
 reference,
}={}){
 if(!REF.test(String(reference||'')))throw Error('findmypart_reference_invalid');
 const secret=encryptionKey(key);
 safeFolder(storeDir);
 const filename=path.join(storeDir,reference+'.enc');
 const stat=fs.lstatSync(filename);
 if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o077)!==0)throw Error('findmypart_private_record_unsafe');
 const doc=JSON.parse(fs.readFileSync(filename,'utf8'));
 if(doc.v!==1)throw Error('findmypart_private_record_version');
 const iv=Buffer.from(doc.iv||'','base64'),tag=Buffer.from(doc.tag||'','base64');
 if(iv.length!==12||tag.length!==16)throw Error('findmypart_private_record_invalid');
 const decipher=crypto.createDecipheriv('aes-256-gcm',secret,iv);
 decipher.setAuthTag(tag);
 const clear=Buffer.concat([decipher.update(Buffer.from(doc.data||'','base64')),decipher.final()]).toString('utf8');
 const data=JSON.parse(clear);
 if(data.schema!=='evercraft.findmypart.customer-inquiry.v1'||data.reference!==reference||
    data.payment_created!==false||data.agent_execution_authorized!==false)throw Error('findmypart_record_integrity_invalid');
 return data;
}

// Publicly safe, non-sensitive intake availability signal. No customer data.
export function findMyPartInquiryReadiness({
 storeDir=process.env.EVERCRAFT_FINDMYPART_LEADS_DIR||path.join(os.homedir(),'.local','state','evercraft','findmypart-leads'),
 key=process.env.EVERCRAFT_FINDMYPART_INTAKE_KEY_B64||'',
}={}){
 try{
  encryptionKey(key);
  const st=fs.lstatSync(storeDir);
  if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o077)!==0)return {intake_available:false};
  fs.accessSync(storeDir,fs.constants.W_OK);
  const alertDir=path.join(storeDir,'alert-outbox');
  const a=fs.lstatSync(alertDir);
  if(!a.isDirectory()||a.isSymbolicLink()||(a.mode&0o077)!==0)return {intake_available:false};
  fs.accessSync(alertDir,fs.constants.W_OK);
  return {intake_available:true};
 }catch{return {intake_available:false}}
}

export function createFindMyPartInquiryHandler({
 storeDir=process.env.EVERCRAFT_FINDMYPART_LEADS_DIR||path.join(os.homedir(),'.local','state','evercraft','findmypart-leads'),
 key=process.env.EVERCRAFT_FINDMYPART_INTAKE_KEY_B64||'',
 now=Date.now,onAlertQueued=()=>{},
 pilotTokenHash=process.env.EVERCRAFT_FINDMYPART_PILOT_TOKEN_SHA256||'',
 pilotPython=process.env.EVERCRAFT_FINDMYPART_PILOT_PYTHON||'/usr/bin/python3',
}={}){
 const recent=new Map();
 let pilotBusy=false;
 return async function handle(req,res){
  if(String(req.headers.origin||'')!==ORIGIN)return send(res,403,{ok:false,error:'origin_not_allowed'});
  if(req.method==='OPTIONS')return send(res,204,{});
  if(req.method!=='POST')return send(res,405,{ok:false,error:'method_not_allowed'});
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return send(res,415,{ok:false,error:'json_required'});
  const token=req.headers['x-fmp-pilot-token'];
  const pilot=token!==undefined;
  if(pilot&&!pilotAuthorized(token,pilotTokenHash))return send(res,403,{ok:false,error:'pilot_unavailable'});
  if(pilot&&pilotBusy)return send(res,429,{ok:false,error:'pilot_busy_retry'});
  if(pilot)pilotBusy=true;
  try{
  const chunks=[];let size=0;
  try{for await(const chunk of req){size+=chunk.length;if(size>(pilot?PILOT_BODY_LIMIT:4096))return send(res,413,{ok:false,error:'request_too_large'});chunks.push(chunk)}}
  catch{return send(res,400,{ok:false,error:'invalid_request'})}
  let input;try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{return send(res,400,{ok:false,error:'invalid_json'})}
  const checked=validateFindMyPartInquiry(input);
  if(checked.honeypot)return send(res,202,{ok:true,received:false});
  if(checked.error)return send(res,422,{ok:false,error:checked.error});
  if(!pilot&&(Object.hasOwn(input,'photos')||Object.hasOwn(input,'photo_consent')))return send(res,422,{ok:false,error:'photo_pilot_required'});
  // No buyer IP, cookies, card numbers, or URL parameters are stored.
  const hash=crypto.createHash('sha256').update(checked.value.email).digest('hex');
  const seen=(recent.get(hash)||[]).filter(time=>now()-time<3600000);
  if(!pilot&&seen.length>=3)return send(res,429,{ok:false,error:'too_many_requests'});
  let secret;
  try{secret=encryptionKey(key);safeFolder(storeDir);safeFolder(path.join(storeDir,'alert-outbox'))}
  catch{return send(res,503,{ok:false,error:'intake_unavailable'})}
  const id='FMP-'+(pilot?crypto.createHmac('sha256',secret).update('findmypart-pilot:'+token).digest('hex').slice(0,24):crypto.randomBytes(12).toString('hex')).toUpperCase();
  if(pilot){
   let photos;
   try{photos=parsePilotPhotos(input)}catch{return send(res,422,{ok:false,error:'invalid_photo_evidence'})}
   const fingerprint=crypto.createHash('sha256').update(JSON.stringify(checked.value)).update(JSON.stringify(photos.map(p=>crypto.createHash('sha256').update(p).digest('hex')))).digest('hex');
   const target=path.join(storeDir,id+'.enc');
   try{
    let record;
    if(fs.existsSync(target)){
     record=readFindMyPartPrivateInquiry({storeDir,key:secret,reference:id});
     if(record.pilot?.fingerprint!==fingerprint)return send(res,409,{ok:false,error:'pilot_already_submitted'});
    }else{
     const clean=[];
     try{for(const photo of photos)clean.push(await normalizePilotPhoto(photo,{python:pilotPython}))}catch{return send(res,422,{ok:false,error:'photo_processing_failed'})}
     record={schema:'evercraft.findmypart.customer-inquiry.v1',reference:id,received_at:new Date(now()).toISOString(),...checked.value,
      state:'NEW_FREE_PILOT_REVIEW_REQUIRED',payment_created:false,agent_execution_authorized:false,
      pilot:{research_fee_cents:0,fingerprint,photo_consent:true,photos:clean}};
     // Atomic publication of complete ciphertext; a crash cannot publish a partial record.
     const temp='.'+id+'-'+crypto.randomBytes(8).toString('hex')+'.tmp';
     try{createFile(storeDir,temp,encrypt(JSON.stringify(record),secret));fs.linkSync(path.join(storeDir,temp),target)}finally{try{fs.unlinkSync(path.join(storeDir,temp))}catch{}}
    }
    const outbox=path.join(storeDir,'alert-outbox');
    const notice=id+'.json';
    const receiptDir=path.join(storeDir,'alert-receipts');
    safeFolder(receiptDir);
    if(!fs.existsSync(path.join(outbox,notice))&&!fs.existsSync(path.join(receiptDir,notice))){
     createFile(outbox,notice,JSON.stringify({schema:'evercraft.findmypart.private-alert.v1',reference:id,received_at:record.received_at,has_customer_pii:false})+'\\n');
    }
    for(const directory of [storeDir,outbox,receiptDir]){const fd=fs.openSync(directory,'r');try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}
    try{onAlertQueued()}catch{}
    return send(res,201,{ok:true,received:true,reference:id,research_fee_cents:0,message:'Private pilot request received for review. No payment or order has been created.'});
   }catch{return send(res,503,{ok:false,error:'intake_receipt_unavailable'})}
  }
  const receivedAt=new Date(now()).toISOString();
  const record={schema:'evercraft.findmypart.customer-inquiry.v1',reference:id,received_at:receivedAt,
    ...checked.value,state:'NEW_HUMAN_REVIEW_REQUIRED',payment_created:false,agent_execution_authorized:false};
  try{
   createFile(storeDir,id+'.enc',encrypt(JSON.stringify(record),secret));
   createFile(path.join(storeDir,'alert-outbox'),id+'.json',
     JSON.stringify({schema:'evercraft.findmypart.private-alert.v1',reference:id,received_at:receivedAt,has_customer_pii:false})+'\n');
  }catch{
   // A saved inquiry without the alert is still private and recoverable by the operator.
   return send(res,503,{ok:false,error:'intake_receipt_unavailable'});
  }
  recent.set(hash,[...seen,now()]);
  try{onAlertQueued()}catch{}
  return send(res,201,{ok:true,received:true,reference:id,
    message:'Part request received for review. No payment or order has been created.'});
  }finally{if(pilot)pilotBusy=false}
 };
}

// Repair the small crash window between securely recording a lead and writing
// its PII-free operator alert. Only authenticated, encrypted records are eligible.
export function reconcileFindMyPartInquiryOutbox({
 storeDir=process.env.EVERCRAFT_FINDMYPART_LEADS_DIR||path.join(os.homedir(),'.local','state','evercraft','findmypart-leads'),
 key=process.env.EVERCRAFT_FINDMYPART_INTAKE_KEY_B64||'',
 limit=100,
}={}){
 const secret=encryptionKey(key);
 safeFolder(storeDir);
 const outbox=path.join(storeDir,'alert-outbox'),receipts=path.join(storeDir,'alert-receipts');
 safeFolder(outbox);safeFolder(receipts);
 let restored=0,examined=0;
 for(const name of fs.readdirSync(storeDir).sort()){
  if(!/^FMP-[A-F0-9]{24}\.enc$/.test(name))continue;
  const reference=name.slice(0,-4);
  if(fs.existsSync(path.join(outbox,reference+'.json'))||fs.existsSync(path.join(receipts,reference+'.json')))continue;
  // Count only records needing recovery: large successful histories must not
  // starve newer orphan leads beyond the first scan page.
  if(++examined>limit)break;
  let record;
  try{record=readFindMyPartPrivateInquiry({storeDir,key:secret,reference})}catch{continue}
  try{
   createFile(outbox,reference+'.json',JSON.stringify({
    schema:'evercraft.findmypart.private-alert.v1',
    reference,received_at:record.received_at,has_customer_pii:false,
   })+'\n');
   restored++;
  }catch(error){if(error?.code!=='EEXIST')throw error}
 }
 return {examined,restored,contains_customer_pii:false};
}

export function createFindMyPartInquiryAlertDispatcher({
 folder=process.env.EVERCRAFT_FINDMYPART_LEADS_DIR||path.join(os.homedir(),'.local','state','evercraft','findmypart-leads'),
 key=process.env.EVERCRAFT_FINDMYPART_INTAKE_KEY_B64||'',
 recipient=process.env.EVERCRAFT_FINDMYPART_OWNER_PRINCIPAL,
 baseUrl=process.env.EVERCRAFT_NOTIFICATION_BASE_URL,
 token=process.env.EVERCRAFT_NOTIFICATION_INGEST_TOKEN,
 notify,
 intervalMs=60000,
}={}){
 const enabled=Boolean(recipient&&(notify||baseUrl&&token));
 if(!enabled)return {enabled:false,dispatch:async()=>({state:'NOT_CONFIGURED'}),start:()=>{},stop:()=>{}};
 const sendNotification=notify||createNotificationClient({baseUrl,token,timeoutMs:3500}).notify;
 let ongoing=false,timer=null;
 async function dispatch(){
  if(ongoing)return {state:'BUSY'};ongoing=true;
  try{
   const alerts=path.join(folder,'alert-outbox'),receipts=path.join(folder,'alert-receipts');
   safeFolder(folder);safeFolder(alerts);safeFolder(receipts);
   if(key)reconcileFindMyPartInquiryOutbox({storeDir:folder,key});
   let accepted=0,failed=0;
   const entries=fs.readdirSync(alerts).filter(name=>/^FMP-[A-F0-9]{24}\.json$/.test(name)).sort().slice(0,15);
   for(const filename of entries){
    const target=path.join(alerts,filename);
    try{
     const stat=fs.lstatSync(target);
     if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o077)!==0)throw Error('unsafe_alert_file');
     const previousReceipt=path.join(receipts,filename);
     // If the inbox acknowledged it before a crash, never send it twice.
     if(fs.existsSync(previousReceipt)){
      const priorStat=fs.lstatSync(previousReceipt);
      if(!priorStat.isFile()||priorStat.isSymbolicLink()||(priorStat.mode&0o077)!==0)throw Error('unsafe_alert_receipt');
      const prior=JSON.parse(fs.readFileSync(previousReceipt,'utf8'));
      if(prior.reference!==filename.slice(0,-5)||prior.relay_inboxed!==true)throw Error('invalid_alert_receipt');
      fs.unlinkSync(target);accepted++;continue;
     }
     const data=JSON.parse(fs.readFileSync(target,'utf8'));
     if(data.schema!=='evercraft.findmypart.private-alert.v1'||!REF.test(data.reference)||filename!==data.reference+'.json')throw Error('invalid_alert');
     const response=await sendNotification({
      schema:'systemia.notification.intent.v2',product:'findmypart',purpose:'operational',
      priority:'high',title:'New FindMyPart part request',
      body:'A new private FindMyPart inquiry is ready for review: '+data.reference,
      recipient_ids:[recipient],evidence_state:'recorded_in_private_findmypart_intake',
      dedupe_key:'findmypart:'+data.reference,dedupe_window_seconds:604800,
      data:{inquiry_reference:data.reference,contains_customer_pii:false},
     });
     if(Number(response?.inboxed??response?.result?.inboxed??0)<1)throw Error('no_inbox_ack');
     createFile(receipts,filename,JSON.stringify({reference:data.reference,relay_inboxed:true,human_seen:false})+'\n');
     fs.unlinkSync(target);accepted++;
    }catch{failed++}
   }
   return {accepted,failed};
  }finally{ongoing=false}
 }
 return {enabled,dispatch,start(){if(timer)return;timer=setInterval(()=>{void dispatch().catch(()=>{})},Math.max(5000,intervalMs));timer.unref?.()},stop(){if(timer)clearInterval(timer);timer=null}};
}
