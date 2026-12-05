import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {assessRadioSource,inspectPinnedRadioHead,validateCachedRadioReview,
 RADIO_SOURCE_PATHS} from '../systemia/organism/kaidance-world-radio-source-review.mjs';

const H='a'.repeat(40);
const code={
 'public/worlds/world-radio-core.mjs':
  "function safeStreamUrl(raw){if(url.protocol!=='https:'||url.username||url.password)return null;if(!host.includes('.')||host.endsWith('.home.arpa'))return null;}",
 'public/worlds/world-radio.mjs':
  "fetch(u,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});audio.src=st.stream;audio.play();",
 'tests/world-radio.test.mjs':
  "test('untrusted station directory cannot make browser audio request');'https://127.0.0.1:8443/live';'https://[::1]/live';",
 'scripts/probe-worlds-radio-public.mjs':
  "const probe={audio_played:false,release_ready:false,redirect:'error'};"
};
function gitHash(data){const b=Buffer.from(data);return createHash('sha1')
 .update(Buffer.from('blob '+b.length+'\0')).update(b).digest('hex')}
function fileRows(rows=code){return Object.fromEntries(RADIO_SOURCE_PATHS.map(path=>
 [path,{text:rows[path],blob_sha:gitHash(rows[path])}]))}
function apiResponse(path,alter={}){
 const data=Buffer.from(code[path]);const record={
  type:'file',path,encoding:'base64',size:data.length,
  sha:gitHash(data),content:data.toString('base64'),...alter};
 return {ok:true,text:async()=>JSON.stringify(record)};
}
test('deterministic read-only reviewer produces a bounded held security packet, not release authorization',()=>{
 const r=assessRadioSource(H,fileRows());
 assert.equal(r.status,'review_complete_release_held');
 assert.equal(r.head_sha,H);
 assert.equal(r.source_paths.length,4);
 assert.equal(Object.values(r.guards).every(Boolean),true);
 assert.equal(r.unresolved_risks.length,3);
 assert.equal(r.runtime_dns_proof_verified,false);
 assert.equal(r.browser_redirect_target_proof_verified,false);
 assert.equal(r.worker_dispatched,false);
 assert.equal(r.provider_mutations,0);
 assert.equal(r.automated_code_changes,0);
 assert.equal(r.independent_production_release_verified,false);
 assert.equal(validateCachedRadioReview(r,H),true);
 assert.equal(validateCachedRadioReview(r,'b'.repeat(40)),false);
 const unsafe=structuredClone(r);unsafe.worker_dispatched=true;
 assert.equal(validateCachedRadioReview(unsafe,H),false);
});
test('missing a stream safety guard becomes a specific source hold, not a false pass',()=>{
 const bad={...code,
  'public/worlds/world-radio.mjs':"fetch(u,{credentials:'include'});audio.src=st.stream;audio.play();"};
 const r=assessRadioSource(H,fileRows(bad));
 assert.equal(r.status,'source_guardrail_gap_held');
 assert.equal(r.guards.catalog_credentials_referrer_redirect_restricted,false);
 assert.equal(r.independent_production_release_verified,false);
 assert.equal(validateCachedRadioReview(r,H),true);
});
test('fixed-head source observer permits four and only four read-only trusted GitHub requests',async()=>{
 const seen=[];
 const fetcher=async(url,options)=>{
  seen.push({url,options});
  const path=RADIO_SOURCE_PATHS.find(path=>url.includes('/contents/'+path+'?ref='+H));
  assert.ok(path);
  assert.equal(options.method,'GET');
  assert.equal(options.redirect,'error');
  assert.equal(options.cache,'no-store');
  assert.equal(options.headers.Authorization,'Bearer stub-token');
  return apiResponse(path);
 };
 const receipt=await inspectPinnedRadioHead({head_sha:H,token:'stub-token',fetcher,
  now:new Date('2026-12-02T12:00:00Z')});
 assert.equal(receipt.status,'review_complete_release_held');
 assert.equal(receipt.reviewed_at,'2026-12-02T12:00:00.000Z');
 assert.equal(validateCachedRadioReview(receipt,H),true);
 assert.equal(seen.length,4);
 assert.deepEqual(seen.map(x=>x.url),RADIO_SOURCE_PATHS.map(path=>
  'https://api.github.com/repos/jgaethle10/forge-operator/contents/'+path+'?ref='+H));
 assert.equal(seen.some(x=>/radio-browser|stream\?|station/.test(x.url)),false);
});
test('wrong Git blob identities, swapped paths, missing token and a spoofed head fail closed',async()=>{
 const bad=[{size:9999},{sha:'b'.repeat(40)},{path:'other.js'},
  {encoding:'utf8'},{type:'symlink'},{content:'AAAAA!'}];
 for(const altered of bad){
  await assert.rejects(()=>inspectPinnedRadioHead({head_sha:H,token:'stub-token',
   fetcher:async url=>{
    const path=RADIO_SOURCE_PATHS.find(p=>url.includes('/contents/'+p+'?'));
    return apiResponse(path,altered);
   }}),/radio_source_blob_/);
 }
 await assert.rejects(()=>inspectPinnedRadioHead({head_sha:'anything',token:'stub-token'}),/authenticated_head_required/);
 await assert.rejects(()=>inspectPinnedRadioHead({head_sha:H,token:''}),/authenticated_head_required/);
});
