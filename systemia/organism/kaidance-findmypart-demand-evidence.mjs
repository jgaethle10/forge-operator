// One-company P0 FindMyPart evidence watcher, not an intake server, CRM, or buyer identity reader.
// Reads only private *file metadata* when the owner explicitly binds an existing inbox dir.
// Never decrypts, sends, quotes, orders, or asserts paid/consented/qualified customers.
import fs from 'node:fs';
import path from 'node:path';

const FMP=/^FMP-[A-F0-9]{24}$/;
const limit=10000;
const isPrivate=st=>st.uid===process.getuid()&&(st.mode&0o077)===0;
function privateRoot(folder){
 if(typeof folder!=='string'||!path.isAbsolute(folder)||path.resolve(folder)!==folder)
  throw Error('owner_inbox_absolute_path_required');
 const st=fs.lstatSync(folder);
 if(!st.isDirectory()||st.isSymbolicLink()||!isPrivate(st)||fs.realpathSync(folder)!==folder)
  throw Error('owner_inbox_private_directory_required');
 return folder;
}
function privateSubdir(folder){
 try{return privateRoot(folder)}
 catch(e){if(e?.code==='ENOENT')return null;throw e}
}
// Metadata only: no decryption and no notification body is read. A local
// artifact is never an independently verified Relay or buyer receipt.
// Three normalized 512 KiB photos, inner base64 and outer ciphertext base64
// fit within 3 MiB including bounded inquiry fields. Notification metadata keeps its 1 MiB cap.
function metadata(file,maxBytes=1048576n){
 const st=fs.lstatSync(file,{bigint:true});
 if(!st.isFile()||st.isSymbolicLink()||st.uid!==BigInt(process.getuid())||
   (st.mode&0o077n)!==0n||st.nlink!==1n||st.size<1n||st.size>maxBytes)return null;
 return [st.dev,st.ino,st.size,st.mtimeNs,st.ctimeNs].map(String).join(':');
}
function listArtifacts(folder,extension){
 if(!folder)return new Map();
 const entries=fs.readdirSync(folder,{withFileTypes:true});
 if(entries.length>limit)throw Error('metadata_capacity_exceeded');
 const found=new Map();
 for(const e of entries){
  if(!e.name.endsWith(extension))continue;
  const ref=e.name.slice(0,-extension.length);
  if(!FMP.test(ref)||!e.isFile())throw Error('unsafe_or_unrecognized_artifact');
  const m=metadata(path.join(folder,e.name));
  if(!m)throw Error('unsafe_or_unrecognized_artifact');
  found.set(ref,m);
 }
 return found;
}
function snapshot(root){
 const entries=fs.readdirSync(root,{withFileTypes:true});
 if(entries.length>limit)throw Error('metadata_capacity_exceeded');
 const records=new Map();
 for(const e of entries.filter(x=>x.name.endsWith('.enc'))){
  const ref=e.name.slice(0,-4);
  if(!FMP.test(ref)||!e.isFile())throw Error('unsafe_or_unrecognized_encrypted_record');
  const m=metadata(path.join(root,e.name),3n*1024n*1024n);
  if(!m)throw Error('unsafe_or_unrecognized_encrypted_record');
  records.set(ref,m);
 }
 const outbox=privateSubdir(path.join(root,'alert-outbox'));
 const receipts=privateSubdir(path.join(root,'alert-receipts'));
 const pending=listArtifacts(outbox,'.json'),acks=listArtifacts(receipts,'.json');
 const directoryIdentity=dir=>{
  if(!dir)return null;
  const st=fs.lstatSync(privateRoot(dir),{bigint:true});
  return [st.dev,st.ino,st.mtimeNs,st.ctimeNs].map(String).join(':');
 };
 const fingerprint=JSON.stringify([directoryIdentity(root),directoryIdentity(outbox),directoryIdentity(receipts),
  ...[records,pending,acks].map(x=>[...x].sort(([a],[b])=>a.localeCompare(b)))]);
 return {records,pending,acks,fingerprint};
}
function held(reason){
 return {schema:'evercraft.kaidance.findmypart-p0-evidence.v1',source_status:reason,
  private_inbox_bound:false,encrypted_record_files_observed:null,
  owner_ack_artifacts_observed:null,pending_notification_artifacts_observed:null,
  notification_recovery_review:null,orphan_notification_artifacts_observed:null,
  overlapping_notification_artifacts_observed:null,qualified_buyer_count_verified:null,
  verified_payments:null,verified_revenue_usd:null,
  no_customer_details_disclosed:true,production_mutated:false,execution_authorized:false};
}
export function inspectFindMyPartDemand({directory=process.env.SYSTEMIA_FINDMYPART_INTAKE_REVIEW_DIR||''}={}){
 if(!directory)return held('held_no_owner_private_inbox_binding');
 try{
  const root=privateRoot(directory);
  const first=snapshot(root),second=snapshot(root);
  if(first.fingerprint!==second.fingerprint)return held('held_inbox_metadata_changed');
  const {records,pending,acks}=second;
  let ack=0,queued=0,unresolved=0,overlap=0,orphan=0;
  for(const ref of records.keys()){
   if(acks.has(ref)){
    ack++;
    if(pending.has(ref))overlap++;
   }else if(pending.has(ref))queued++;
   else unresolved++;
  }
  for(const m of [pending,acks])for(const ref of m.keys())if(!records.has(ref))orphan++;
  return {schema:'evercraft.kaidance.findmypart-p0-evidence.v1',
   source_status:records.size?'encrypted_records_metadata_only':'bound_private_inbox_no_records',
   private_inbox_bound:true,encrypted_record_files_observed:records.size,
   owner_ack_artifacts_observed:ack,pending_notification_artifacts_observed:queued,
   notification_recovery_review:unresolved,orphan_notification_artifacts_observed:orphan,
   overlapping_notification_artifacts_observed:overlap,
   qualified_buyer_count_verified:null,verified_payments:null,verified_revenue_usd:null,
   no_customer_details_disclosed:true,production_mutated:false,execution_authorized:false};
 }catch(e){
  if(e?.message==='metadata_capacity_exceeded')return held('held_inbox_metadata_capacity_exceeded');
  if(e?.message==='unsafe_or_unrecognized_encrypted_record')return held('held_unsafe_or_unrecognized_encrypted_record');
  return held('held_inbox_metadata_unavailable_or_unsafe');
 }
}
export function findMyPartRevenueReviewCandidate(report){
 if(report?.schema!=='evercraft.kaidance.findmypart-p0-evidence.v1')
  throw Error('findmypart_p0_provenance_required');
 return {work_key:'findmypart:p0:commercial-evidence-review',
  lane_key:'findmypart-p0',priority:0,
  action:report.private_inbox_bound&&(report.notification_recovery_review>0||report.orphan_notification_artifacts_observed>0||report.overlapping_notification_artifacts_observed>0)?
   'reconcile_private_inquiry_notification_artifacts_before_buyer_review':
   report.private_inbox_bound&&report.encrypted_record_files_observed>0?
   'review_encrypted_customer_inquiries_on_authorized_owner_host':
   'verify_private_inbox_binding_and_public_buyer_intake_readiness',
  authority:'founder_operator_review_required',
  evidence_class:report.source_status,
  execution_authorized:false,outreach_authorized:false,
  customer_contact_authorized:false,checkout_authorized:false,
  claims_customer_or_revenue_verified:false};
}
