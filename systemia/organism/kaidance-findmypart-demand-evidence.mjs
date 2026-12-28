// One-company P0 FindMyPart evidence watcher, not an intake server, CRM, or buyer identity reader.
// Reads only private *file metadata* when the owner explicitly binds an existing inbox dir.
// Never decrypts, sends, quotes, orders, or asserts paid/consented/qualified customers.
import fs from 'node:fs';
import path from 'node:path';

const FMP=/^FMP-[A-F0-9]{24}$/;
const privateRoot=(folder)=>{
 if(typeof folder!=='string'||!path.isAbsolute(folder))throw Error('owner_inbox_absolute_path_required');
 const resolved=path.resolve(folder),st=fs.lstatSync(resolved);
 if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o077)!==0||
    fs.realpathSync(resolved)!==resolved)throw Error('owner_inbox_private_directory_required');
 return resolved;
};
function privateSubdir(folder){
 try{
  const st=fs.lstatSync(folder);
  if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o077)!==0||
     fs.realpathSync(folder)!==folder)return null;
  return folder;
 }catch(e){if(e?.code==='ENOENT')return null;throw e}
}
function privateFile(folder,filename){
 if(!folder)return false;
 const file=path.join(folder,filename);
 try{
  const st=fs.lstatSync(file);
  return st.isFile()&&!st.isSymbolicLink()&&(st.mode&0o077)===0&&st.size<=1024*1024;
 }catch(e){if(e?.code==='ENOENT')return false;throw e}
}
function held(reason){
 return {schema:'evercraft.kaidance.findmypart-p0-evidence.v1',source_status:reason,
  private_inbox_bound:false,encrypted_record_files_observed:null,
  owner_ack_artifacts_observed:null,pending_notification_artifacts_observed:null,
  notification_recovery_review:null,qualified_buyer_count_verified:null,
  verified_payments:null,verified_revenue_usd:null,
  no_customer_details_disclosed:true,production_mutated:false,execution_authorized:false};
}
export function inspectFindMyPartDemand({directory=process.env.SYSTEMIA_FINDMYPART_INTAKE_REVIEW_DIR||''}={}){
 if(!directory)return held('held_no_owner_private_inbox_binding');
 try{
  const root=privateRoot(directory);
  const all=fs.readdirSync(root,{withFileTypes:true});
  if(all.length>10000)return held('held_inbox_metadata_capacity_exceeded');
  const relevant=all.filter(x=>x.name.endsWith('.enc'));
  const refs=[];
  for(const entry of relevant){
    const ref=entry.name.slice(0,-4),name=entry.name;
    if(!FMP.test(ref)||!entry.isFile()||!privateFile(root,name))
      return held('held_unsafe_or_unrecognized_encrypted_record');
    refs.push(ref);
  }
  const outbox=privateSubdir(path.join(root,'alert-outbox'));
  const receipts=privateSubdir(path.join(root,'alert-receipts'));
  let ack=0,pending=0,unresolved=0;
  for(const ref of refs){
   const name=ref+'.json';
   if(privateFile(receipts,name))ack++;
   else if(privateFile(outbox,name))pending++;
   else unresolved++;
  }
  return {schema:'evercraft.kaidance.findmypart-p0-evidence.v1',
   source_status:refs.length?'encrypted_records_metadata_only':'bound_private_inbox_no_records',
   private_inbox_bound:true,encrypted_record_files_observed:refs.length,
   owner_ack_artifacts_observed:ack,pending_notification_artifacts_observed:pending,
   notification_recovery_review:unresolved,
   qualified_buyer_count_verified:null,verified_payments:null,verified_revenue_usd:null,
   no_customer_details_disclosed:true,production_mutated:false,execution_authorized:false};
 }catch{
  return held('held_inbox_metadata_unavailable_or_unsafe');
 }
}
export function findMyPartRevenueReviewCandidate(report){
 if(report?.schema!=='evercraft.kaidance.findmypart-p0-evidence.v1')
  throw Error('findmypart_p0_provenance_required');
 return {work_key:'findmypart:p0:commercial-evidence-review',
  lane_key:'findmypart-p0',priority:0,
  action:report.private_inbox_bound&&report.encrypted_record_files_observed>0?
   'review_encrypted_customer_inquiries_on_authorized_owner_host':
   'verify_private_inbox_binding_and_public_buyer_intake_readiness',
  authority:'founder_operator_review_required',
  evidence_class:report.source_status,
  execution_authorized:false,outreach_authorized:false,
  customer_contact_authorized:false,checkout_authorized:false,
  claims_customer_or_revenue_verified:false};
}
