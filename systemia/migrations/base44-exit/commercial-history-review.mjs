// Offline read-only migration review. Base44 records are historical claims,
// not native identity, provider truth, or authorization. No raw rows in output.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const A='694612db777e391542fd0333',B='6aa059677743abfe5aa8710e',C='698d76447fd0d2b8c1dd5e6b';
export const SOURCE_ENTITIES=Object.freeze({
 RevenueProspect:A,RevenueReceipt:A,ExternalOutreachReceipt:A,EmailThreadControl:A,
 OutboundContactLedger:B,OutboundTargetIdentity:B,RecoveryOutreachLedger:C,RecoveryTargetIdentity:C
});
const hold=()=>{throw Error('legacy_commercial_evidence_hold')};
const obj=x=>x&&typeof x==='object'&&!Array.isArray(x);
const key=x=>typeof x==='string'?x.trim():'';
const address=x=>{const s=key(x).toLowerCase();return /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(s)?s:''};
const stamp=x=>typeof x==='string'&&/(?:Z|[+-]\d\d:\d\d)$/.test(x)&&Number.isFinite(Date.parse(x));
const set=(rows,k,fn=key)=>new Set(rows.map(x=>fn(x[k])).filter(Boolean));
function groups(rows,k,fn=key){
 const m=new Map();for(const r of rows){const v=fn(r[k]);if(v)m.set(v,[...(m.get(v)||[]),r])}return m;
}
const overlap=(a,b)=>[...a].filter(x=>b.has(x)).length;
const dupGroups=m=>[...m.values()].filter(a=>a.length>1);
const hard=r=>r.suppression_state==='hard'||['bounced','declined'].includes(r.touch_state);
const stop=r=>['do_not_contact','declined','lost'].includes(r.status);
const linkedContact=r=>['contacted','responded'].includes(r.status)||Number(r.outreach_count)>0;
const fingerprint=b=>'sha256:'+createHash('sha256').update(b).digest('hex');

export function reviewLegacyCommercialHistory(snapshot,{now=Date.now()}={}){
 if(!obj(snapshot)||snapshot.schema!=='evercraft.migration.base44-commercial-history.v1'||
 !stamp(snapshot.observed_at)||!Number.isFinite(now)||Date.parse(snapshot.observed_at)>now||
 snapshot.read_only!==true||!Array.isArray(snapshot.sources)||
 snapshot.sources.length!==Object.keys(SOURCE_ENTITIES).length)hold();
 const all={};
 for(const source of snapshot.sources){
  if(!obj(source)||!Object.hasOwn(SOURCE_ENTITIES,source.entity_name)||
   source.app_id!==SOURCE_ENTITIES[source.entity_name]||Object.hasOwn(all,source.entity_name)||
   !Number.isSafeInteger(source.limit)||source.limit<1||source.limit>500||
   source.skip!==0||source.listing_exhausted!==true||!Array.isArray(source.rows)||
   source.rows.length>=source.limit||source.count!==source.rows.length||
   source.rows.some(r=>!obj(r)||!key(r.id))||set(source.rows,'id').size!==source.rows.length)hold();
  all[source.entity_name]=source.rows;
 }
 const P=all.RevenueProspect,V=all.RevenueReceipt,E=all.ExternalOutreachReceipt,T=all.EmailThreadControl,
  L=all.OutboundContactLedger,I=all.OutboundTargetIdentity,R=all.RecoveryOutreachLedger,RI=all.RecoveryTargetIdentity;
 const pids=groups(P,'id'),pkeys=groups(P,'prospect_key'),pemail=groups(P,'email',address),
  lemail=groups(L,'normalized_email',address),eemail=groups(E,'counterparty_email',address);
 const activeI=I.filter(x=>x.state==='active'),ikey=groups(activeI,'target_key'),targets=set(L,'target_key');
 const identityEmails=new Map();let malformedAliasRows=0;
 for(const x of I){
  let aliases;try{aliases=JSON.parse(x.emails_json??'[]')}catch{malformedAliasRows++;continue}
  if(!Array.isArray(aliases)||aliases.some(y=>typeof y!=='string')){malformedAliasRows++;continue}
  for(const y of aliases){const e=address(y);if(e&&key(x.target_key)){if(!identityEmails.has(e))identityEmails.set(e,new Set());identityEmails.get(e).add(key(x.target_key))}}
 }
 let linked=0,orphaned=0,withoutLink=0,conflicting=0;
 for(const r of V){
  const id=key(r.prospect_id),pk=key(r.prospect_key);
  if(!id&&!pk){withoutLink++;continue}
  const a=id?pids.get(id):undefined,b=pk?pkeys.get(pk):undefined;
  // Preserve a missing/conflicting supplied link; do not pick whichever resolves.
  if((id&&(!a||a.length!==1))||(pk&&(!b||b.length!==1))){
   if(a||b)conflicting++;else orphaned++;continue;
  }
  if(a&&b&&a[0].id!==b[0].id){conflicting++;continue}
  linked++;
 }
 const prior=P.filter(x=>linkedContact(x)||lemail.has(address(x.email))||eemail.has(address(x.email)));
 const dupEmail=dupGroups(pemail),dupProvider=dupGroups(groups(L,'source_message_id'));
 const missingTargets=[...targets].filter(t=>!ikey.has(t));
 const priorThreadStops=T.filter(x=>x.hard_stop===true);
 const out={
  schema:'evercraft.migration.legacy-commercial-review.v1',state:'historical_reconciliation_required',
  observed_at:snapshot.observed_at,source_counts:Object.fromEntries(Object.entries(all).map(([k,v])=>[k,v.length])),
  prospects:{distinct_source_ids:pids.size,distinct_prospect_keys:pkeys.size,
   duplicate_email_groups:dupEmail.length,rows_with_prior_contact_indicators:prior.length,
   stop_or_closed_rows:P.filter(stop).length,
   exact_contact_ledger_route_overlap:P.filter(x=>lemail.has(address(x.email))).length,
   exact_external_receipt_route_overlap:P.filter(x=>eemail.has(address(x.email))).length,
   exact_identity_route_overlap:P.filter(x=>identityEmails.has(address(x.email))).length},
  receipts:{linked_unambiguous:linked,orphaned,without_link:withoutLink,conflicting_or_partial_links:conflicting,
   distinct_receipt_keys:set(V,'receipt_key').size,legacy_payment_verified_labels:V.filter(x=>x.receipt_type==='payment_verified').length},
  contact:{distinct_ledger_targets:targets.size,missing_active_identity_targets:missingTargets.length,
   ledger_rows_without_target:L.filter(x=>!key(x.target_key)).length,
   duplicate_active_identity_groups:dupGroups(ikey).length,malformed_alias_rows:malformedAliasRows,
   duplicate_provider_id_groups:dupProvider.length,duplicate_provider_rows:dupProvider.reduce((n,a)=>n+a.length,0),
   ledger_hard_or_bounced_or_declined_rows:L.filter(hard).length,
   ledger_held_rows:L.filter(x=>x.touch_state==='held').length,
   thread_hard_stops:priorThreadStops.length,duplicate_thread_keys:dupGroups(groups(T,'thread_key')).length,
   global_thread_id_overlap:overlap(set(L,'source_thread_id'),set(T,'gmail_thread_id')),
   recovery_provider_id_overlap:overlap(set(L,'source_message_id'),set(R,'provider_message_id')),
   recovery_target_key_overlap:overlap(targets,set(RI,'target_key'))},
  preservation:{legacy_exact_route_minimum_days:7,legacy_written_global_default_days:7,legacy_target_minimum_days:3,
   native_policy_reconciliation_required:true,preserve_all_holds:true,do_not_infer_aliases_from_shared_domains:true,
   no_prior_contact_clearance:true,legacy_grants_imported:false,legacy_runtime_required:false},
  provider_history_verified:false,full_history_confirmed:false,canonical_registry_mutated:false,
  native_ledger_mutated:false,verified_cash_usd:null,send_authority:false,external_effects_authorized:false
 };
 return out;
}

export function readLegacyCommercialHistory({file,now=Date.now()}={}){
 if(typeof file!=='string'||!path.isAbsolute(file)||path.normalize(file)!==file||
 fs.realpathSync(path.dirname(file))!==path.dirname(file))hold();
 const d=fs.lstatSync(path.dirname(file));if(!d.isDirectory()||d.uid!==process.getuid()||(d.mode&0o077))hold();
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const s=fs.fstatSync(fd);if(!s.isFile()||s.uid!==process.getuid()||(s.mode&0o077)||s.nlink!==1||s.size>16000000)hold();
  const bytes=fs.readFileSync(fd);return {...reviewLegacyCommercialHistory(JSON.parse(bytes),{now}),source_fingerprint:fingerprint(bytes)};
 }finally{fs.closeSync(fd)}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  if(process.argv.length!==4||process.argv[2]!=='--private-snapshot')hold();
  console.log(JSON.stringify(readLegacyCommercialHistory({file:process.argv[3]}),null,2));
 }catch{console.error('legacy_commercial_evidence_hold');process.exitCode=1}
}
