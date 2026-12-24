// Read-only evidence adapter for the existing Gmail reconciliation engine.
// A partial SENT archive can establish positive prior-contact observations,
// never completeness, clearance, quota, identity, or authority.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {randomBytes} from 'node:crypto';
import {reconcileGmailOutreach} from './gmail-reconciliation.mjs';

const hold=()=>{throw Error('commercial_sent_archive_review_hold')};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,256}$/.test(x);
const count=x=>Number.isSafeInteger(x)&&x>=0;
const noLock=d=>['.archive-lock','.heartbeat-lock'].every(n=>{
 try{fs.lstatSync(path.join(d,n));return false}catch(e){if(e.code==='ENOENT')return true;throw e}
});
function privateRead(dir,name,max){
 const fd=fs.openSync(path.join(dir,name),fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const a=fs.fstatSync(fd);
  if(!a.isFile()||a.uid!==process.getuid()||a.nlink!==1||(a.mode&0o077)||a.size>max)hold();
  const b=fs.readFileSync(fd),z=fs.fstatSync(fd);
  if(b.length!==a.size||z.size!==a.size||z.mtimeMs!==a.mtimeMs||z.ctimeMs!==a.ctimeMs)hold();
  return b.toString('utf8');
 }finally{fs.closeSync(fd)}
}
export function projectSentArchiveReview({listing,rows,receipt,prospects,organizationRegistry=null,now=new Date()}={}){
 if(!Number.isFinite(+now)||!listing||listing.schema!=='evercraft.systemia.gmail-history-checkpoint.v1'||
 listing.scope!=='sent'||listing.query!=='in:anywhere -in:drafts in:sent'||
 listing.listing_exhausted!==true||listing.next_page!==null||!count(listing.pages)||listing.pages>500||
 !/^[a-f0-9]{64}$/.test(listing.mailbox_binding_ref||'')||
 !Number.isFinite(Date.parse(listing.started_at))||Date.parse(listing.started_at)>+now||
 !Array.isArray(listing.ids)||listing.ids.length>listing.pages*500||
 listing.ids.some(x=>!id(x))||new Set(listing.ids).size!==listing.ids.length||
 !receipt||receipt.schema!=='evercraft.systemia.gmail-archive-heartbeat.v1'||
 !['checkpoint_saved','listed_archive_collected'].includes(receipt.status)||
 receipt.send_authority!==false||receipt.coverage_verified!==false||
 receipt.provider_send_performed!==false||receipt.full_history_confirmed!==false||
 receipt.provider_quota_verified!==false||receipt.checkpoint_saved!==true||
 receipt.listing_exhausted!==true||receipt.reason!==null||
 !count(receipt.provider_requests)||receipt.provider_requests>50||
 !count(receipt.tick)||!Number.isFinite(Date.parse(receipt.at))||
 Math.floor(Date.parse(receipt.at)/300000)!==receipt.tick||Date.parse(receipt.at)>+now||
 Date.parse(receipt.at)<Date.parse(listing.started_at)||
 !Array.isArray(rows)||rows.length>listing.ids.length||
 receipt.listed_ids!==listing.ids.length||receipt.metadata_saved!==rows.length||
 (receipt.status==='listed_archive_collected')!==(rows.length===listing.ids.length)||
 !Array.isArray(prospects)||prospects.length>400)hold();
 for(let i=0;i<rows.length;i++){
  const r=rows[i];
  if(!r||r.message_id!==listing.ids[i]||r.direction!=='outbound'||
  !Array.isArray(r.to_addresses)||!Number.isFinite(Date.parse(r.occurred_at)))hold();
 }
 // Force incomplete history and unknown provider cap, regardless of caller.
 // Existing engine owns exact-route and explicit-organization matching.
 const report=reconcileGmailOutreach({messages:rows,prospects,organizationRegistry,
  now:new Date(+now).toISOString(),hmacKey:randomBytes(32).toString('hex'),
  historyComplete:false,providerDailyCap:null});
 return {schema:'evercraft.revenue.sent-archive-evidence-review.v1',
  state:'partial_sent_evidence_review',observed_at:new Date(+now).toISOString(),
  archive_observed_at:receipt.at,archive_rows:rows.length,listed_ids:listing.ids.length,
  valid_message_rows:report.record_coverage.valid,invalid_rows:report.record_coverage.invalid,
  candidate_rows:report.prospects.length,organization_registry_valid:report.organization_registry_valid,
  observed_prior_contact_rows:report.prospects.filter(p=>p.prior_contact).length,
  observed_prior_organization_rows:report.prospects.filter(p=>p.prior_organization_contact).length,
  // No raw contacts, hashes, message IDs, candidate names, bodies or clearance.
  unresolved_candidate_rows:report.prospects.filter(p=>!p.prior_contact&&!p.prior_organization_contact).length,
  full_history_confirmed:false,coverage_verified:false,provider_quota_verified:false,
  contact_clearance:false,send_authority:false,provider_send_performed:false,
  registry_mutated:false,verified_cash_usd:null};
}
export function readOwnedSentArchiveReview({prospects,organizationRegistry=null,now=new Date()}={}){
 if(os.hostname().toLowerCase()!=='nextgen'||process.env.GITHUB_ACTIONS==='true')hold();
 const root=path.join(os.homedir(),'.local/state/evercraft-revenue-desk');
 const dir=path.join(root,'gmail-sent-archive-v1');
 for(const d of [root,dir]){
  const s=fs.lstatSync(d);
  if(fs.realpathSync(d)!==d||!s.isDirectory()||s.uid!==process.getuid()||(s.mode&0o077))hold();
 }
 if(!noLock(dir))hold();
 const receipt=privateRead(dir,'heartbeat-receipt.json',32768);
 const listing=privateRead(dir,'listing.json',64000000);
 const journal=privateRead(dir,'metadata.jsonl',268435456);
 if(journal&&!journal.endsWith('\n'))hold();
 if(!noLock(dir)||receipt!==privateRead(dir,'heartbeat-receipt.json',32768)||
 listing!==privateRead(dir,'listing.json',64000000))hold();
 return projectSentArchiveReview({listing:JSON.parse(listing),receipt:JSON.parse(receipt),
  rows:journal.split('\n').filter(Boolean).map(JSON.parse),prospects,organizationRegistry,now});
}
