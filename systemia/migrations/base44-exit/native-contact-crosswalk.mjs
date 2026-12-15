// Exact-route, suppression-only migration review. Never changes authority or customer records.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {reviewLegacyCommercialHistory} from './commercial-history-review.mjs';
const hold=()=>{throw Error('native_contact_crosswalk_hold')};
const email=x=>typeof x==='string'&&/^[^\s<>@]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(x.trim())?x.trim().toLowerCase():null;
const key=x=>typeof x==='string'?x.trim():'';
const digest=x=>createHash('sha256').update(x).digest('hex');
function array(x){try{const a=JSON.parse(x??'[]');return Array.isArray(a)?a:[]}catch{return []}}
function add(map,k,v){if(!k)return;if(!map.has(k))map.set(k,new Set());map.get(k).add(v)}
export function crosswalk({snapshot,registry,now=Date.now()}){
 const review=reviewLegacyCommercialHistory(snapshot,{now});
 if(!Array.isArray(registry?.organizations)||!registry.organizations.length)hold();
 const index=new Map(),orgs=new Map(),subjects=new Set();
 for(const o of registry.organizations){
  if(!key(o.organization_key)||orgs.has(o.organization_key)||!key(o.evidence_ref)||!['clear','customer_hold','do_not_contact','review_required'].includes(o.state)||!Array.isArray(o.contact_emails)||!o.contact_emails.length||!Array.isArray(o.contact_subject_refs)||!o.contact_subject_refs.length)hold();
  orgs.set(o.organization_key,o);
  for(const s of o.contact_subject_refs){if(!/^contact:[A-Za-z0-9_.:-]{1,120}$/.test(s)||subjects.has(s))hold();subjects.add(s)}
  for(const a of o.contact_emails){const e=email(a);if(!e||index.has(e)&&index.get(e)!==o.organization_key)hold();index.set(e,o.organization_key)}
  const bindings=new Set();for(const b of o.contact_bindings??[]){const e=email(b.email);if(!e||bindings.has(e)||index.get(e)!==o.organization_key||!o.contact_subject_refs.includes(b.subject_ref))hold();bindings.add(e)}
 }
 const S=Object.fromEntries(snapshot.sources.map(s=>[s.entity_name,s.rows]));
 const targetRoutes=new Map(),threads=new Map();
 for(const r of S.OutboundTargetIdentity)for(const e of array(r.emails_json))add(targetRoutes,key(r.target_key),email(e));
 for(const r of S.OutboundContactLedger){const e=email(r.normalized_email);add(targetRoutes,key(r.target_key),e);add(threads,key(r.source_thread_id),e)}
 for(const r of S.RecoveryOutreachLedger){const e=email(r.route);add(targetRoutes,key(r.target_key),e);add(threads,key(r.provider_thread_id),e)}
 const claims=[];
 function claim(entity,r,routes,reason){
  const valid=[...new Set(routes.filter(Boolean))];
  const organizations=[...new Set(valid.map(e=>index.get(e)).filter(Boolean))];
  claims.push({entity_name:entity,source_id:r.id,reason,matched_orgs:organizations,unmapped_routes:valid.filter(e=>!index.has(e)).length,route_count:valid.length});
 }
 for(const r of S.RevenueProspect)if(['contacted','responded','submitted_acknowledged','do_not_contact','declined','lost'].includes(r.status)||Number(r.outreach_count)>0||r.no_automated_followup===true)claim('RevenueProspect',r,[email(r.email)],'historical_prospect_review');
 for(const r of S.OutboundContactLedger)claim('OutboundContactLedger',r,[email(r.normalized_email),...(targetRoutes.get(key(r.target_key))??[])],'historical_contact_review');
 for(const r of S.EmailThreadControl)if(r.hard_stop===true)claim('EmailThreadControl',r,[email(r.counterparty),...(threads.get(key(r.gmail_thread_id))??[])],'historical_thread_stop');
 for(const r of S.ExternalOutreachReceipt)claim('ExternalOutreachReceipt',r,[email(r.counterparty_email)],'historical_external_contact_review');
 for(const r of S.RecoveryOutreachLedger)claim('RecoveryOutreachLedger',r,[email(r.route),...(targetRoutes.get(key(r.target_key))??[])],'historical_recovery_contact_review');
 const proposals=new Map();let unmatched=0,ambiguous=0,partial=0;
 for(const c of claims){
  if(!c.matched_orgs.length)unmatched++;
  if(c.matched_orgs.length>1)ambiguous++;
  if(c.unmapped_routes)partial++;
  // Multiple possible organizations are all held for review, never merged.
  for(const k of c.matched_orgs){if(!proposals.has(k))proposals.set(k,{organization_key:k,current_state:orgs.get(k).state,proposed_state:orgs.get(k).state==='clear'?'review_required':orgs.get(k).state,evidence:[]});proposals.get(k).evidence.push({entity_name:c.entity_name,source_id:c.source_id,reason:c.reason})}
 }
 return {summary:{schema:'evercraft.migration.native-contact-crosswalk.v1',state:'owner_review_required',historical_records:Object.values(review.source_counts).reduce((a,b)=>a+b,0),native_organizations:orgs.size,historical_claims:claims.length,matched_claims:claims.length-unmatched,unmatched_claims:unmatched,ambiguous_claims:ambiguous,partially_unmapped_claims:partial,organizations_requiring_review:proposals.size,clear_organizations_recommended_for_hold:[...proposals.values()].filter(p=>p.current_state==='clear').length,all_legacy_holds_preserved_in_source:true,provider_history_verified:false,registry_mutated:false,send_authority:false,verified_cash_usd:null},private_proposals:[...proposals.values()],unresolved_claims:claims.filter(c=>c.matched_orgs.length!==1||c.unmapped_routes>0)};
}
function privateRead(file){
 if(!path.isAbsolute(file)||fs.realpathSync(path.dirname(file))!==path.dirname(file))hold();
 const parent=fs.lstatSync(path.dirname(file));if(!parent.isDirectory()||parent.uid!==process.getuid()||(parent.mode&0o077))hold();
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{const s=fs.fstatSync(fd);if(!s.isFile()||s.uid!==process.getuid()||s.nlink!==1||(s.mode&0o077)||s.size>16000000)hold();return fs.readFileSync(fd)}finally{fs.closeSync(fd)}
}
function main(){
 if(process.argv.length!==3)hold();
 const dir=path.join(os.homedir(),'.local/state/evercraft-revenue-desk/legacy-recovery-20261215');
 const source=privateRead(path.join(dir,'snapshot.json')),registry=privateRead(process.argv[2]);
 const r=crosswalk({snapshot:JSON.parse(source),registry:JSON.parse(registry)});
 const receipt={...r,source_sha256:digest(source),registry_sha256:digest(registry)};
 const out=path.join(dir,'native-contact-crosswalk-'+receipt.registry_sha256.slice(0,16)+'.json');
 const bytes=JSON.stringify(receipt,null,2);
 try{const fd=fs.openSync(out,'wx',0o600);try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}catch(e){if(e.code!=='EEXIST')throw e;if(privateRead(out).toString('utf8')!==bytes)hold()}
 console.log(JSON.stringify({...r.summary,private_review_saved:true},null,2));
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){try{main()}catch{console.error('native_contact_crosswalk_hold');process.exitCode=1}}
