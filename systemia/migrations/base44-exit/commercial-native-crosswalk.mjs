// Offline candidate crosswalk only; source history cannot create identity or permission.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {reviewLegacyCommercialHistory} from './commercial-history-review.mjs';
import {projectSentArchiveReview} from '../../revenue-desk/owned-sent-archive-review.mjs';
const fail=()=>{throw Error('legacy_native_crosswalk_hold')};
const str=x=>typeof x==='string'?x.trim():'';
const email=x=>{const v=str(x).toLowerCase().replace(/^mailto:/,'');return v.length<=254&&/^[^\s<>@]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(v)?v:''};
const sha=b=>createHash('sha256').update(b).digest('hex');
const add=(m,k,v)=>{if(k&&v){if(!m.has(k))m.set(k,new Set());m.get(k).add(v)}};
const union=(...sets)=>new Set(sets.flatMap(s=>[...(s||[])]));
const unique=(m,k)=>m.get(k)?.size===1?[...m.get(k)][0]:null;
const stop=r=>['do_not_contact','declined','lost'].includes(r.status)||r.no_automated_followup===true||r.hard_stop===true||r.do_not_contact===true||['hard','soft'].includes(r.suppression_state)||['held','bounced','declined','replied'].includes(r.touch_state)||['held','blocked','declined','failed','replied'].includes(r.state);
const prior=(name,r)=>['ExternalOutreachReceipt','OutboundContactLedger','RecoveryOutreachLedger','EmailThreadControl'].includes(name)||['contacted','responded'].includes(r.status)||Number(r.outreach_count)>0;
function registryIndex(registry){
 if(!Array.isArray(registry?.organizations)||!registry.organizations.length)fail();
 const routes=new Map(),keys=new Map(),subjects=new Set();
 for(const o of registry.organizations){
  const key=str(o?.organization_key);
  if(!key||keys.has(key)||!['clear','customer_hold','do_not_contact','review_required'].includes(o.state)||!str(o.evidence_ref)||!Array.isArray(o.contact_emails)||!o.contact_emails.length||!Array.isArray(o.contact_subject_refs)||!o.contact_subject_refs.length)fail();
  keys.set(key,o.state);
  for(const s of o.contact_subject_refs){
   if(typeof s!=='string'||!/^contact:[A-Za-z0-9_.:-]{1,120}$/.test(s)||subjects.has(s))fail();
   subjects.add(s);
  }
  const bindings=new Map();
  if(o.contact_bindings!==undefined){
   if(!Array.isArray(o.contact_bindings))fail();
   for(const b of o.contact_bindings){
    const e=email(b?.email);
    if(!e||bindings.has(e)||!o.contact_emails.some(x=>email(x)===e)||!o.contact_subject_refs.includes(b.subject_ref))fail();
    bindings.set(e,b.subject_ref);
   }
  }
  for(const e0 of o.contact_emails){
   const e=email(e0);if(!e||routes.has(e))fail();
   routes.set(e,{key,subject:bindings.get(e)||null});
  }
 }
 return {routes,keys};
}
export function buildNativeCrosswalk(snapshot,registry,{now=Date.now()}={}){
 const history=reviewLegacyCommercialHistory(snapshot,{now}),{routes,keys}=registryIndex(registry);
 const all=Object.fromEntries(snapshot.sources.map(x=>[x.entity_name,x.rows]));
 const targetRoutes=new Map(),threadTargets=new Map(),threadRoutes=new Map(),prospectsById=new Map(),prospectsByKey=new Map();
 const activeTargets=new Set(all.OutboundTargetIdentity.filter(r=>r.state==='active').map(r=>str(r.target_key)));
 for(const r of all.OutboundTargetIdentity){
  if(r.state!=='active')continue;
  let a;try{a=JSON.parse(r.emails_json??'[]')}catch{fail()}
  if(!Array.isArray(a)||a.some(x=>typeof x!=='string'))fail();
  for(const e of a)add(targetRoutes,str(r.target_key),email(e));
 }
 // Historical direct routes remain claims. Join only by literal target/thread IDs.
 for(const [name,route,thread] of [['OutboundContactLedger','normalized_email','source_thread_id'],['RecoveryOutreachLedger','route','provider_thread_id']]){
  for(const r of all[name]){
   const t=str(r.target_key),e=email(r[route]),h=str(r[thread]);
   add(targetRoutes,t,e);add(threadTargets,h,t);add(threadRoutes,h,e);
  }
 }
 const targetMatches=new Map();
 for(const [t,es] of targetRoutes){
  for(const e of es)add(targetMatches,t,routes.get(e)?.key);
 }
 const heldTargets=new Set();
 for(const name of ['OutboundContactLedger','RecoveryOutreachLedger']){
  for(const r of all[name])if(stop(r)&&str(r.target_key))heldTargets.add(str(r.target_key));
 }
 const heldThreads=new Set(all.EmailThreadControl.filter(stop).map(r=>str(r.gmail_thread_id)).filter(Boolean));
 const heldOrgs=new Set();
 const results=[];
 function candidate(name,r,{direct='',targets=[],thread='',extra=[],linkConflict=false}={}){
  const hits=union(direct&&routes.has(direct)?[routes.get(direct).key]:[],...targets.map(t=>targetMatches.get(t)),extra);
  const reasons=['historical_review_only'];
  const held=stop(r)||targets.some(t=>heldTargets.has(t))||heldThreads.has(thread);
  if(held)reasons.push('legacy_hold_or_stop_indicator');
  if(prior(name,r))reasons.push('legacy_prior_contact_review_required');
  if(targets.some(t=>!activeTargets.has(t)))reasons.push('legacy_target_identity_missing');
  if(linkConflict)reasons.push('legacy_link_unresolved');
  const key=hits.size===1&&!linkConflict?[...hits][0]:null;
  if(hits.size>1)reasons.push('multiple_native_organization_candidates');
  if(!hits.size)reasons.push('no_exact_native_route_match');
  const state=key?keys.get(key):null;
  if(state&&state!=='clear')reasons.push('native_organization_already_held');
  const binding=key&&direct&&routes.get(direct)?.key===key?routes.get(direct).subject:null;
  if(key&&!binding)reasons.push('no_explicit_direct_subject_binding');
  if(held)for(const k of hits)heldOrgs.add(k);
  const item={source_entity:name,source_id:r.id,organization_candidates:[...hits].sort(),native_organization_key:key,native_subject_ref:binding||null,native_registry_state:state,reasons,disposition:'review_only',send_authority:false};
  results.push(item);return item;
 }
 for(const r of all.RevenueProspect){
  const c=candidate('RevenueProspect',r,{direct:email(r.email)});
  add(prospectsById,str(r.id),c);add(prospectsByKey,str(r.prospect_key),c);
 }
 for(const r of all.RevenueReceipt){
  const id=str(r.prospect_id),k=str(r.prospect_key),a=id?unique(prospectsById,id):null,b=k?unique(prospectsByKey,k):null;
  const bad=Boolean((id&&!a)||(k&&!b)||(a&&b&&a!==b));
  candidate('RevenueReceipt',r,{extra:union(a?.organization_candidates,b?.organization_candidates),linkConflict:bad});
 }
 for(const r of all.ExternalOutreachReceipt)candidate('ExternalOutreachReceipt',r,{direct:email(r.counterparty_email)});
 for(const r of all.EmailThreadControl){
  const h=str(r.gmail_thread_id),ts=[...(threadTargets.get(h)||[])],es=threadRoutes.get(h)||[];
  candidate('EmailThreadControl',r,{direct:email(r.counterparty),targets:ts,thread:h,extra:[...es].map(e=>routes.get(e)?.key).filter(Boolean)});
 }
 for(const r of all.OutboundContactLedger)candidate('OutboundContactLedger',r,{direct:email(r.normalized_email),targets:[str(r.target_key)].filter(Boolean),thread:str(r.source_thread_id)});
 for(const r of all.OutboundTargetIdentity)candidate('OutboundTargetIdentity',r,{targets:[str(r.target_key)].filter(Boolean)});
 for(const r of all.RecoveryOutreachLedger)candidate('RecoveryOutreachLedger',r,{direct:email(r.route),targets:[str(r.target_key)].filter(Boolean),thread:str(r.provider_thread_id)});
 for(const r of all.RecoveryTargetIdentity)candidate('RecoveryTargetIdentity',r,{targets:[str(r.target_key)].filter(Boolean)});
 const counts={};
 for(const row of results){
  const c=counts[row.source_entity]??={rows:0,exact_single_organization_candidates:0,ambiguous_candidates:0,no_candidate:0,unresolved_link:0,explicit_subject_candidates:0,legacy_stop_indicators:0};
  c.rows++;if(row.native_organization_key)c.exact_single_organization_candidates++;else if(row.organization_candidates.length>1)c.ambiguous_candidates++;else if(row.reasons.includes('legacy_link_unresolved'))c.unresolved_link++;else c.no_candidate++;
  if(row.native_subject_ref)c.explicit_subject_candidates++;
  if(row.reasons.includes('legacy_hold_or_stop_indicator'))c.legacy_stop_indicators++;
 }
 const summary={schema:'evercraft.migration.legacy-native-crosswalk-review.v1',state:'owner_review_required',source_rows:results.length,registry_organizations:keys.size,source_counts:history.source_counts,by_source:counts,native_organizations_with_legacy_hold_candidates:heldOrgs.size,native_clear_organizations_with_legacy_hold_candidates:[...heldOrgs].filter(k=>keys.get(k)==='clear').length,provider_history_verified:false,registry_authority_independently_verified:false,canonical_registry_mutated:false,native_ledger_mutated:false,send_authority:false,verified_cash_usd:null};
 return {summary,review_candidates:results};
}
// Prepare first-registry commissioning from an independently owner-reviewed
// proposed mapping, not from an assumed existing registry. Historical claims
// can only make the proposed state more restrictive. Unmapped routes remain
// denied by the native ledger. The result is not identity or contact authority.
export function prepareNativeRegistryCommissioning(snapshot,proposedRegistry,{now=Date.now()}={}){
 const crosswalk=buildNativeCrosswalk(snapshot,proposedRegistry,{now});
 const restricted=new Set();
 for(const r of crosswalk.review_candidates){
  if(r.reasons.includes('legacy_hold_or_stop_indicator')||
     r.reasons.includes('legacy_prior_contact_review_required')||
     r.reasons.includes('multiple_native_organization_candidates')||
     r.reasons.includes('legacy_link_unresolved')){
   for(const key of r.organization_candidates)restricted.add(key);
  }
 }
 // Every verified route must have an explicit subject binding. Do not
 // invent one from a domain, alias ordering, or a historical target.
 const organizations=proposedRegistry.organizations.map(o=>{
  if(!Array.isArray(o.contact_bindings)||
    o.contact_bindings.length!==o.contact_emails.length||
    o.contact_emails.some(e=>!o.contact_bindings.some(b=>email(b.email)===email(e))))fail();
  const state=o.state==='clear'&&restricted.has(o.organization_key)?'review_required':o.state;
  return {...structuredClone(o),state};
 });
 const registry={...structuredClone(proposedRegistry),organizations};
 const summary={schema:'evercraft.migration.native-registry-commissioning-review.v1',
  state:'owner_review_required',organizations:organizations.length,
  newly_held:organizations.filter((o,i)=>o.state!==proposedRegistry.organizations[i].state).length,
  prior_or_restricted_organizations:restricted.size,
  candidate_clear:organizations.filter(o=>o.state==='clear').length,
  provider_history_verified:false,identity_authority_verified:false,
  canonical_registry_mutated:false,send_authority:false};
 return {registry,summary};
}
// Combine the already validated legacy review and SENT archive evidence.
// A provider-positive observation can only add a hold. Absence of evidence
// from either source cannot clear a proposed registry. No runtime mutation.
export function prepareCombinedNativeRegistryCommissioning(snapshot,proposedRegistry,archive,{now=Date.now()}={}){
 const legacy=prepareNativeRegistryCommissioning(snapshot,proposedRegistry,{now});
 const orgs=legacy.registry.organizations;
 if(orgs.length>400||orgs.reduce((n,o)=>n+o.contact_emails.length,0)>400||
    !archive||!Number.isFinite(now))fail();
 const review=orgs.map(o=>{
  const r=projectSentArchiveReview({
   listing:archive.listing,rows:archive.rows,receipt:archive.receipt,
   prospects:[{prospect_key:o.organization_key,business_email:o.contact_emails[0]}],
   organizationRegistry:orgs,now:new Date(now)
  });
  if(r.organization_registry_valid!==true||r.candidate_rows!==1||
     r.invalid_rows!==0||r.send_authority!==false||r.contact_clearance!==false)fail();
  return {organization_key:o.organization_key,
    provider_prior_contact_observed:r.observed_prior_contact_rows>0||r.observed_prior_organization_rows>0,
    legacy_review_state:o.state,
    proposed_state:o.state==='clear'?'review_required':o.state,
    contact_clearance:false};
 });
 const organizations=orgs.map((o,i)=>({...o,state:review[i].proposed_state}));
 return {registry:{...legacy.registry,organizations},review,
  summary:{schema:'evercraft.migration.combined-native-registry-review.v1',
   state:'owner_review_required',organizations:orgs.length,
   legacy_newly_held:legacy.summary.newly_held,
   provider_prior_contact_organizations:review.filter(r=>r.provider_prior_contact_observed).length,
   provider_prior_contact_with_legacy_candidate_clear:review.filter(r=>r.provider_prior_contact_observed&&r.legacy_review_state==='clear').length,
   unresolved_provider_history_organizations:review.filter(r=>!r.provider_prior_contact_observed).length,
   archive_rows:archive.rows.length,archive_observed_at:archive.receipt.at,
   candidate_clear:0,provider_history_verified:false,identity_authority_verified:false,
   provider_quota_verified:false,canonical_registry_mutated:false,
   native_ledger_mutated:false,send_authority:false,verified_cash_usd:null}};
}
function privateRead(file,max){
 if(typeof file!=='string'||!path.isAbsolute(file)||path.normalize(file)!==file||fs.realpathSync(path.dirname(file))!==path.dirname(file))fail();
 const d=fs.lstatSync(path.dirname(file));if(!d.isDirectory()||d.uid!==process.getuid()||(d.mode&0o077))fail();
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{const s=fs.fstatSync(fd);if(!s.isFile()||s.uid!==process.getuid()||(s.mode&0o077)||s.nlink!==1||s.size>max)fail();return fs.readFileSync(fd)}finally{fs.closeSync(fd)}
}
function main(){
 if(process.argv[2]==='--prepare-commissioning'){
  const [snapshotFile,expectedHash,proposedFile,expectedProposalHash]=process.argv.slice(3);
  if(process.argv.length!==7||![expectedHash,expectedProposalHash].every(x=>/^[a-f0-9]{64}$/.test(x)))fail();
  const raw=privateRead(snapshotFile,16000000),proposal=privateRead(proposedFile,16000000);
  if(sha(raw)!==expectedHash||sha(proposal)!==expectedProposalHash)fail();
  const result=prepareNativeRegistryCommissioning(JSON.parse(raw),JSON.parse(proposal));
  const output=path.join(path.dirname(snapshotFile),'native-registry-commissioning-review.json');
  const bytes=JSON.stringify({...result,snapshot_sha256:sha(raw),proposal_sha256:sha(proposal)},null,2);
  const fd=fs.openSync(output,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL|fs.constants.O_NOFOLLOW,0o600);
  try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
  console.log(JSON.stringify({...result.summary,private_review_saved:true,review_sha256:sha(bytes)},null,2));
  return;
 }
 const [snapshotFile,expectedHash,registryFile]=process.argv.slice(2);
 if(process.argv.length!==5||!/^[a-f0-9]{64}$/.test(expectedHash)||path.basename(registryFile)!=='organization-registry.json')fail();
 const raw=privateRead(snapshotFile,16000000),reg=privateRead(registryFile,16000000);
 if(sha(raw)!==expectedHash)fail();
 const result=buildNativeCrosswalk(JSON.parse(raw),JSON.parse(reg));
 const output=path.join(path.dirname(snapshotFile),'native-crosswalk-review.json');
 const bytes=JSON.stringify({...result,snapshot_sha256:sha(raw),registry_sha256:sha(reg)},null,2);
 const fd=fs.openSync(output,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL|fs.constants.O_NOFOLLOW,0o600);
 try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
 console.log(JSON.stringify({...result.summary,private_review_saved:true,snapshot_sha256:sha(raw),registry_sha256:sha(reg)},null,2));
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))try{main()}catch{console.error('legacy_native_crosswalk_hold');process.exitCode=1}
