// A bounded Systemia World Radio source-evidence review, not an agent-code writer.
// A fixed four-file GitHub GET allowlist is tied to the current exact PR head.
// Source text never executes, and neither a source test nor review grants release.
import {createHash} from 'node:crypto';
import {planWorldRadioVotePatch} from './kaidance-world-radio-patch-candidate.mjs';

export const RADIO_SOURCE_PATHS=Object.freeze([
 'public/worlds/world-radio-core.mjs',
 'public/worlds/world-radio.mjs',
 'tests/world-radio.test.mjs',
 'scripts/probe-worlds-radio-public.mjs'
]);
const SHA40=/^[a-f0-9]{40}$/;
const sha=v=>'sha256:'+createHash('sha256').update(JSON.stringify(v)).digest('hex');
const LIMIT_BYTES=128*1024;
const REPO='jgaethle10/forge-operator';
const EVIDENCE_SCHEMA='evercraft.kaidance.world-radio.source-review.v1';
const residual=Object.freeze([
 'browser_media_redirect_final_destination_not_independently_verified',
 'dns_rebinding_and_resolved_ip_not_independently_verified',
 'station_rights_privacy_and_iphone_audio_unverified'
]);
export function assessRadioSource(head_sha,files){
 if(!SHA40.test(head_sha||'')||!files||
    RADIO_SOURCE_PATHS.some(p=>typeof files[p]?.text!=='string'||
     !SHA40.test(files[p]?.blob_sha||'')))
  throw Error('radio_source_review_exact_head_files_required');
 const core=files[RADIO_SOURCE_PATHS[0]].text;
 const ui=files[RADIO_SOURCE_PATHS[1]].text;
 const tests=files[RADIO_SOURCE_PATHS[2]].text;
 const probe=files[RADIO_SOURCE_PATHS[3]].text;
 // These are source-shape observations, not a semantic security proof.
 const guards={
  https_credential_free_stream_url:core.includes('function safeStreamUrl(raw)')&&
   core.includes("url.protocol!=='https:'")&&core.includes('url.username||url.password'),
  ip_literals_and_internal_dns_filtered:core.includes("host.endsWith('.home.arpa')")&&
   core.includes("!host.includes('.')")&&core.includes('host.endsWith'),
  catalog_credentials_referrer_redirect_restricted:ui.includes("credentials:'omit'")&&
   ui.includes("referrerPolicy:'no-referrer'")&&ui.includes("redirect:'error'"),
  direct_user_started_broadcaster_media:ui.includes('audio.src=st.stream')&&
   ui.includes('audio.play()'),
  local_stream_attacks_in_regression_tests:tests.includes('untrusted station directory cannot make browser audio request')&&
   tests.includes('https://127.0.0.1:8443/live')&&tests.includes('https://[::1]/live'),
  owned_public_probe_is_not_broadcaster_proof:probe.includes('audio_played:false')&&
   probe.includes('release_ready:false')&&probe.includes("redirect:'error'")
 };
 const guardrails_present=Object.values(guards).every(Boolean);
 const blob_shas=Object.fromEntries(RADIO_SOURCE_PATHS.map(p=>[p,files[p].blob_sha]));
 const review={schema:EVIDENCE_SCHEMA,repo:REPO,head_sha,
  source_paths:[...RADIO_SOURCE_PATHS],blob_shas,guards,
  observed_scope:'fixed_source_shape_review_only',
  status:guardrails_present?'review_complete_release_held':'source_guardrail_gap_held',
  next_work_key:'world-radio:stream-redirect-dns-security-review',
  unresolved_risks:[...residual],
  runtime_dns_proof_verified:false,browser_redirect_target_proof_verified:false,
  human_station_rights_review_verified:false,physical_phone_audio_verified:false,
  automated_code_changes:0,provider_mutations:0,worker_dispatched:false,
  independent_production_release_verified:false
 };
 // A vetted deterministic source transformation can be *proposed* here.
 // Proposal is not executed, committed, pushed or treated as tested code.
 review.source_patch_candidate=planWorldRadioVotePatch({head_sha,sourceReview:review,files}).candidate;
 review.receipt_hash=sha({...review,receipt_hash:null});
 return review;
}
function gitBlobHash(buffer){
 return createHash('sha1').update(Buffer.from('blob '+buffer.length+'\0')).update(buffer)
  .digest('hex');
}
function decodePinnedBlob(json,expectedPath){
 if(json?.type!=='file'||json.path!==expectedPath||
  json.encoding!=='base64'||!SHA40.test(json.sha||'')||
  !Number.isInteger(json.size)||json.size<1||json.size>LIMIT_BYTES||
  typeof json.content!=='string')throw Error('radio_source_blob_identity_invalid');
 const base64=json.content.replace(/\s/g,'');
 if(!/^[A-Za-z0-9+/]+={0,2}$/.test(base64))throw Error('radio_source_blob_base64_invalid');
 const raw=Buffer.from(base64,'base64');
 if(raw.length!==json.size||raw.toString('base64')!==base64||
    gitBlobHash(raw)!==json.sha)
  throw Error('radio_source_blob_integrity_mismatch');
 return {blob_sha:json.sha,text:new TextDecoder('utf-8',{fatal:true}).decode(raw)};
}
export async function inspectPinnedRadioHead({
 head_sha,token,fetcher=fetch,now=new Date()
}={}){
 if(!SHA40.test(head_sha||'')||typeof token!=='string'||!token.length)
  throw Error('radio_source_review_authenticated_head_required');
 const clock=new Date(now);
 if(!Number.isFinite(clock.getTime()))throw Error('radio_source_review_clock_invalid');
 const base='https://api.github.com/repos/'+REPO+'/contents/';
 const files={};
 for(const path of RADIO_SOURCE_PATHS){
  const ctl=new AbortController();
  const timer=setTimeout(()=>ctl.abort(),9000);
  let json;
  try{
   const url=base+path+'?ref='+head_sha;
   const response=await fetcher(url,{
    method:'GET',redirect:'error',cache:'no-store',signal:ctl.signal,
    headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+token,
     'X-GitHub-Api-Version':'2022-11-28',
     'User-Agent':'evercraft-kaidance-radio-source-review'}
   });
   if(!response.ok)throw Error('radio_source_review_github_http_'+response.status);
   const raw=await response.text();
   if(raw.length>350000)throw Error('radio_source_review_api_budget_exceeded');
   json=JSON.parse(raw);
  }finally{clearTimeout(timer);}
  files[path]=decodePinnedBlob(json,path);
 }
 const result=assessRadioSource(head_sha,files);
 return {...result,reviewed_at:clock.toISOString()};
}
export function validateCachedRadioReview(v,head_sha){
 if(v?.schema!==EVIDENCE_SCHEMA||v.head_sha!==head_sha||
  !['review_complete_release_held','source_guardrail_gap_held'].includes(v.status)||
  v.worker_dispatched!==false||v.provider_mutations!==0||
  v.source_patch_candidate?.schema!=='evercraft.kaidance.world-radio.code-candidate.v1'||
  v.source_patch_candidate.head_sha!==head_sha||
  !['candidate_proposed','no_change_required','held_source_review',
     'held_source_identity','held_source_anchor_drift'].includes(v.source_patch_candidate.status)||
  v.source_patch_candidate.worker_dispatched!==false||
  v.source_patch_candidate.code_write_authorized!==false||
  v.source_patch_candidate.red_green_proof_executed!==false||
  v.source_patch_candidate.pr_created!==false||
  (v.source_patch_candidate.status==='candidate_proposed'&&
   !/^sha256:[a-f0-9]{64}$/.test(v.source_patch_candidate.candidate_digest||''))||
  v.automated_code_changes!==0||
  v.runtime_dns_proof_verified!==false||
  v.browser_redirect_target_proof_verified!==false||
  v.independent_production_release_verified!==false||
  v.source_paths?.join('|')!==RADIO_SOURCE_PATHS.join('|')||
  RADIO_SOURCE_PATHS.some(p=>!SHA40.test(v.blob_shas?.[p]||''))||
  v.receipt_hash!==sha({...Object.fromEntries(Object.entries(v).filter(([k])=>
   k!=='reviewed_at'&&k!=='receipt_hash')),receipt_hash:null}))
  return false;
 return true;
}
