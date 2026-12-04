// FIELD-001: offline review of explicitly supplied first-party public evidence.
// No network, scheduling, customer contact, account enrollment or runtime mutation.
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {reviewFieldEvidence} from './kaidance-field-intelligence-review.mjs';
const root=path.resolve(fileURLToPath(new URL('../../',import.meta.url)));
const registryPath=path.join(root,'registry/kaidance-global-opportunity-sources.v1.json');
export function evaluateFieldSnapshot(snapshot,registry,{now=new Date()}={}){
 if(snapshot?.schema!=='evercraft.field-intelligence.manual-source-review.v1'||
 snapshot.method!=='first_party_public_browser_review'||
 snapshot.source_claims_live!==false||
 snapshot.authority!=='research_only_no_enrollment_or_outreach'||
 !Array.isArray(snapshot.observations)||
 snapshot.observations.some(x=>x?.reviewed_at!==snapshot.reviewed_at||
 x?.evidence_ref!==x?.source_url))
  throw Error('field_snapshot_invalid');
 const result=reviewFieldEvidence({registry,observations:snapshot.observations,now});
 // Notes are context for a human reviewer, not verified eligibility or instructions.
 const notes=new Map(snapshot.observations.map(x=>[x.source_url,x.review_note]));
 return {...result,candidates:result.candidates.map(x=>({...x,
  review_note:typeof notes.get(x.source_url)==='string'?notes.get(x.source_url).slice(0,1000):null,
  review_note_is_untrusted:true,
  destination:'existing_systemia_operator_review_only',
  revenue_desk_admission_authorized:false}))};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  if(process.argv.length!==3)throw Error('usage: node kaidance-field-intelligence-snapshot.mjs <review-json>');
  const filename=process.argv[2];
  if(!fs.statSync(filename).isFile()||fs.statSync(filename).size>262144)throw Error('field_snapshot_size_or_type');
  const registry=JSON.parse(fs.readFileSync(registryPath,'utf8'));
  const snapshot=JSON.parse(fs.readFileSync(filename,'utf8'));
  const result=evaluateFieldSnapshot(snapshot,registry);
  console.log(JSON.stringify(result,null,2));
 }catch(e){console.error(String(e.message||e));process.exitCode=1;}
}
