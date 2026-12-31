#!/usr/bin/env node
// Evercraft-owned local operator utility. Never serve this through public Fabric.
// By default emits references/status only; buyer PII requires explicit --reveal.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {readFindMyPartPrivateInquiry,reconcileFindMyPartInquiryOutbox} from '../systemia/mcp/findmypart-public-inquiry.mjs';
import {prepareFindMyPartQuote} from '../systemia/mcp/findmypart-private-quote.mjs';
import {planResidentialInvestigation} from '../systemia/findmypart/residential-investigation.mjs';
import {buildResidentialSourceReport} from '../systemia/findmypart/residential-source-report.mjs';

const directory=process.env.EVERCRAFT_FINDMYPART_LEADS_DIR||
 path.join(os.homedir(),'.local','state','evercraft','findmypart-leads');
const key=process.env.EVERCRAFT_FINDMYPART_INTAKE_KEY_B64||'';
const refPattern=/^FMP-[A-F0-9]{24}$/;
function checkPrivateDir(){
 const st=fs.lstatSync(directory);
 if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o077)!==0)
   throw Error('unsafe_private_inbox');
}
function print(value){process.stdout.write(JSON.stringify(value,null,2)+'\n')}
function list(){
 checkPrivateDir();
 const ids=fs.readdirSync(directory).filter(x=>/^FMP-[A-F0-9]{24}\.enc$/.test(x)).sort();
 return ids.map(filename=>{
  const reference=filename.slice(0,-4);
  const target=path.join(directory,filename),stat=fs.lstatSync(target);
  if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o077)!==0)return {reference,state:'unsafe_file'};
  const sent=fs.existsSync(path.join(directory,'alert-receipts',reference+'.json'));
  const pending=fs.existsSync(path.join(directory,'alert-outbox',reference+'.json'));
  return {reference,recorded_at_utc:stat.birthtime.toISOString(),notification:sent?'owner_inbox_ack':pending?'queued':'recovery_needed'};
 });
}
async function main(){
 const [command,reference,arg3,arg4]=process.argv.slice(2);
 if(command==='list'){
  const entries=list();
  print({schema:'evercraft.findmypart.private-inbox-list.v1',count:entries.length,contains_buyer_pii:false,entries});
  return;
 }
 if(command==='status'){
  const entries=list();
  const counts={queued:0,owner_inbox_ack:0,recovery_needed:0,unsafe_file:0};
  for(const entry of entries)counts[entry.notification||entry.state]++;
  print({schema:'evercraft.findmypart.private-operator-status.v1',
    total:entries.length,notifications:counts,
    notification_configured:Boolean(process.env.EVERCRAFT_FINDMYPART_OWNER_PRINCIPAL&&
      process.env.EVERCRAFT_NOTIFICATION_BASE_URL&&process.env.EVERCRAFT_NOTIFICATION_INGEST_TOKEN),
    payment_verified:false,contains_buyer_pii:false,
    note:'Inbox acknowledgement is not proof of human review or customer reply.'});
  return;
 }
 if(command==='reconcile'){
  const result=reconcileFindMyPartInquiryOutbox({storeDir:directory,key});
  print({schema:'evercraft.findmypart.private-outbox-recovery.v1',...result});
  return;
 }
 if(command==='show'){
  if(!refPattern.test(String(reference||'')))throw Error('valid_reference_required');
  if(arg3!=='--reveal')throw Error('explicit_reveal_flag_required');
  checkPrivateDir();
  const record=readFindMyPartPrivateInquiry({storeDir:directory,key,reference});
  print({schema:'evercraft.findmypart.private-review.v1',
    warning:'PRIVATE BUYER DETAILS. For authorized operator use only; do not paste into public CI, issues or analytics.',
    reference:record.reference,received_at:record.received_at,
    part_description:record.part_description,equipment_context:record.equipment_context,
    reply_email:record.email,state:record.state,
    payment_created:record.payment_created,agent_execution_authorized:record.agent_execution_authorized,
    ...(record.pilot?{pilot:{research_fee_cents:record.pilot.research_fee_cents,photo_count:record.pilot.photos.length}}:{}),
  });
  return;
 }
 if(command==='export-photos'){
  if(!refPattern.test(String(reference||'')))throw Error('valid_reference_required');
  if(arg3!=='--reveal')throw Error('explicit_reveal_flag_required');
  checkPrivateDir();
  const record=readFindMyPartPrivateInquiry({storeDir:directory,key,reference});
  if(record.state!=='NEW_FREE_PILOT_REVIEW_REQUIRED'||record.pilot?.photo_consent!==true||record.pilot?.research_fee_cents!==0||!Array.isArray(record.pilot.photos)||record.pilot.photos.length<1||record.pilot.photos.length>3)throw Error('no_authorized_pilot_photos');
  const photos=record.pilot.photos.map(photo=>{
   const bytes=Buffer.from(photo.data_b64||'','base64');
   if(photo.mime!=='image/jpeg'||bytes.length!==photo.bytes||bytes.length<4||bytes.length>512*1024||
    bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217||
    crypto.createHash('sha256').update(bytes).digest('hex')!==photo.sha256)throw Error('invalid_private_photo');
   return bytes;
  });
  // Explicit temporary plaintext export, owned directory only. Operator deletes after review.
  const target=fs.mkdtempSync(path.join(directory,'.photo-review-'));
  fs.chmodSync(target,0o700);
  try{
   photos.forEach((bytes,i)=>fs.writeFileSync(path.join(target,'photo-'+(i+1)+'.jpg'),bytes,{mode:0o600,flag:'wx'}));
  }catch(error){fs.rmSync(target,{recursive:true,force:true});throw error}
  print({reference,photo_count:photos.length,private_export_directory:target,warning:'PRIVATE PLAINTEXT. Delete this temporary directory after review. Never upload or share without authorization.'});
  return;
 }
 if(command==='plan-residential'||command==='report-residential'){
  if(!refPattern.test(String(reference||'')))throw Error('valid_reference_required');
  if(arg3!=='--reveal')throw Error('explicit_reveal_flag_required');
  checkPrivateDir();
  const record=readFindMyPartPrivateInquiry({storeDir:directory,key,reference});
  let observation={};
  if(!process.stdin.isTTY){
   const chunks=[];let size=0;
   for await(const chunk of process.stdin){size+=chunk.length;if(size>65536)throw Error('observation_too_large');chunks.push(chunk)}
   const raw=Buffer.concat(chunks).toString('utf8').trim();
   if(raw)observation=JSON.parse(raw);
  }
  if(!observation||typeof observation!=='object'||Array.isArray(observation))throw Error('invalid_observation');
  const plan=planResidentialInvestigation(record,observation);
  if(command==='report-residential')print({warning:'PRIVATE REVIEW DRAFT. Indexed supplier listings only; recheck before delivery.',reference,...buildResidentialSourceReport(plan,{reviewedObservations:observation.recovery_observations??[]})});
  else print({warning:'PRIVATE CASE PLAN. No live supplier search or fit confirmation. Do not publish.',reference,...plan});
  return;
 }
 if(command==='quote'){
  if(!refPattern.test(String(reference||'')))throw Error('valid_reference_required');
  if(arg4!=='--reveal')throw Error('explicit_reveal_flag_required');
  checkPrivateDir();
  const record=readFindMyPartPrivateInquiry({storeDir:directory,key,reference});
  print(prepareFindMyPartQuote(record,arg3));
  return;
 }
 throw Error('usage: node scripts/findmypart-owner-inbox.mjs list|status|reconcile|show FMP-<id> --reveal|export-photos FMP-<id> --reveal|plan-residential FMP-<id> --reveal|report-residential FMP-<id> --reveal|quote FMP-<id> quick|deep|rescue --reveal');
}
main().catch(error=>{
 process.stderr.write('FindMyPart owner inbox: '+String(error?.message||'operation_failed')+'\n');
 process.exitCode=1;
});
