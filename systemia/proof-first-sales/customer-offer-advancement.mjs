// Owner-private customer request -> existing scoped offer preparation.
// No provider dispatch, payment, inference of consent, or new scheduler.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {projectCustomerActions} from '../revenue-desk/customer-action-review.mjs';
import {prepareDemandOffers} from './demand-offer-preparation.mjs';
import {buildScopedPortfolio} from '../saban/revenue-swarm.mjs';
const digest=x=>createHash('sha256').update(x).digest('hex');
const fresh=(v,now)=>Number.isFinite(Date.parse(v))&&Date.parse(v)<=+now&&+now-Date.parse(v)<=3600000;
export function advanceCustomerOffers({packets,reviews,portfolio,painIndex,now=new Date()}={}){
 if(!Array.isArray(reviews)||reviews.length>100||!Number.isFinite(+now))throw Error('customer_offer_input_hold');
 const projection=projectCustomerActions(packets,{now});
 const byMessage=new Map(),duplicates=new Set();
 for(const e of reviews){
  if(typeof e?.message_id!=='string')throw Error('customer_offer_review_identity');
  if(byMessage.has(e.message_id))duplicates.add(e.message_id);
  byMessage.set(e.message_id,e);
 }
 const held=[],signals=[],bindings=new Map();
 for(const x of projection.actions){
  const e=byMessage.get(x.message_id);
  const hold=reason=>held.push({source_ref:x.source_ref,reason});
  if(x.state==='suppression_review'){hold('suppression_review');continue;}
  // Any conflicting or rejected source receipt prevents advancement of the batch.
  if(projection.counts.conflicts||projection.counts.rejected){hold('source_reconciliation_required');continue;}
  if(!e||duplicates.has(x.message_id)||!fresh(e.reviewed_at,now)||
     e.thread_id!==x.thread_id||e.recipient!==x.recipient||e.excerpt_sha256!==x.excerpt_sha256||
     e.source_ref!==x.source_ref||e.external_effects_authorized!==false||
     e.current_thread_checked!==true||e.history_reviewed!==true||
     e.contact_suppressed!==false||e.unfulfilled_commitment!==false||
     !Number.isSafeInteger(e.unanswered_outbound)||e.unanswered_outbound<0||e.unanswered_outbound>=2||
     typeof e.business!=='string'||!e.business.trim()||!x.offer_keys.includes(e.offer_review?.capability_key)){
   hold('exact_current_customer_scope_review_required');continue;
  }
  const key='gmail:'+x.message_id;
  signals.push({prospect_key:key,business:e.business,source_kind:'client_request',observed_at:x.observed_at,
   evidence_refs:[x.source_ref],demand_evidence_ref:x.source_ref,demand_text:x.excerpt,
   opted_out:false,unfulfilled_commitment:false,unanswered_outbound:e.unanswered_outbound,
   offer_review:{...e.offer_review,source_ref:x.source_ref,history_reviewed:true,contact_suppressed:false}});
  bindings.set(key,{message_id:x.message_id,thread_id:x.thread_id,recipient:x.recipient,excerpt_sha256:x.excerpt_sha256});
 }
 const result=prepareDemandOffers(signals,{portfolio,painIndex,now});
 return {schema:'evercraft.systemia.customer-offer-advancement.v1',
  review_only:true,reviewer_assertions_unverified:true,external_effects_authorized:false,send_authority:false,payment_verified:false,
  counts:{requests:projection.actions.length,advanced:result.counts.reviewed_drafts,held:held.length+result.counts.held},
  held,rows:result.rows.map(x=>({...x,binding:bindings.get(x.prospect_key)}))};
}
function privateRead(file){
 if(!path.isAbsolute(file)||path.normalize(file)!==file||fs.realpathSync(path.dirname(file))!==path.dirname(file))throw Error('customer_offer_private_path');
 const dir=fs.lstatSync(path.dirname(file));
 if(!dir.isDirectory()||dir.uid!==process.getuid()||(dir.mode&0o077))throw Error('customer_offer_private_dir');
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{const st=fs.fstatSync(fd);if(!st.isFile()||st.uid!==process.getuid()||(st.mode&0o077)||st.nlink!==1||st.size>4000000)throw Error('customer_offer_private_file');return fs.readFileSync(fd);}
 finally{fs.closeSync(fd);}
}
export function executeCustomerOffers({input,outputDirectory,portfolio,painIndex,now=new Date()}={}){
 const bytes=privateRead(input),p=JSON.parse(bytes);
 if(p.schema!=='evercraft.systemia.customer-offer-input.v1'||p.external_effects_authorized!==false||!fresh(p.observed_at,now))throw Error('customer_offer_input_hold');
 if(!path.isAbsolute(outputDirectory)||path.normalize(outputDirectory)!==outputDirectory||fs.realpathSync(outputDirectory)!==outputDirectory)throw Error('customer_offer_private_dir');
 const dir=fs.lstatSync(outputDirectory);if(!dir.isDirectory()||dir.uid!==process.getuid()||(dir.mode&0o077))throw Error('customer_offer_private_dir');
 const result=advanceCustomerOffers({packets:p.packets,reviews:p.reviews,portfolio,painIndex,now});
 const body=Buffer.from(JSON.stringify({input_sha256:digest(bytes),...result})+'\n'),key=digest(body);
 const out=path.join(outputDirectory,'customer-offer-'+key+'.json');
 let reused=false;
 try{const fd=fs.openSync(out,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL|fs.constants.O_NOFOLLOW,0o600);try{fs.writeFileSync(fd,body);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}
 catch(e){if(e.code!=='EEXIST'||!privateRead(out).equals(body))throw e;reused=true;}
 const fd=fs.openSync(outputDirectory,'r');try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
 return {schema:'evercraft.systemia.customer-offer-execution.v1',packet_sha256:key,counts:result.counts,reused,send_authority:false,payment_verified:false};
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 try{if(process.argv.length!==4)throw Error('customer_offer_usage');
 const [input,outputDirectory]=process.argv.slice(2);
 const read=p=>JSON.parse(fs.readFileSync(new URL('../../'+p,import.meta.url),'utf8'));
 console.log(JSON.stringify(executeCustomerOffers({input,outputDirectory,portfolio:buildScopedPortfolio({catalog:read('public/.well-known/evercraft-machine-catalog.json'),registry:read('registry/catalog.json')}),painIndex:read('public/.well-known/evercraft-pain-index.json')})));
 }catch{console.error('CUSTOMER_OFFER_EXECUTION_HELD');process.exitCode=1}
}
