import test from 'node:test';
import assert from 'node:assert/strict';
import {probeWorldsRadioPublic,RADIO_PUBLIC_SCHEMA} from '../scripts/probe-worlds-radio-public.mjs';

const origin='https://worlds.example.org';
const paths={
  '/worlds/':'<html><link href="./world-radio.css"><script src="./world-radio.mjs"></script></html>',
  '/worlds/hidden-world/yakima-walk/':'<html>Present-day radio <link href="../../world-radio.css"><script src="../../world-radio.mjs"></script></html>',
  '/worlds/hidden-world/yakima-standalone.html':'<html><link href="../world-radio.css"><script src="../world-radio.mjs"></script></html>',
  '/worlds/world-radio.mjs':'RADIO_BROWSER_MIRRORS; Test sound on this device; PRESENT-DAY',
  '/worlds/world-radio-core.mjs':'export const normalizeRadioStations = radioQuery;',
  '/worlds/world-radio.css':'.world-radio-panel{} .wr-mini{} .wr-device-check{}'
};
const response=(path,status=200)=>new Response(paths[path]||'',{status,headers:{
  'content-type':path.endsWith('.css')?'text/css':path.endsWith('.mjs')?'text/javascript':'text/html'
}});
const fixture=(mutate=()=>{})=>{
  const calls=[];
  const fetchFn=async(url,options)=>{
    calls.push({url,options});
    return mutate(new URL(url).pathname,response,calls)||response(new URL(url).pathname);
  };
  return {calls,fetchFn};
};
const fixedTime=()=> '2026-11-30T20:00:00.000Z';
test('radio public probe fails closed before any network request without a configured HTTPS origin',async()=>{
  const {calls,fetchFn}=fixture();
  for(const invalid of ['', 'http://worlds.example.org','https://worlds.example.org/path',
    'https://a.base44.app','https://worlds.example.org/?token=private']){
    const r=await probeWorldsRadioPublic(invalid,{fetchFn,observedAt:fixedTime});
    assert.equal(r.verified,false);
    assert.equal(r.release_ready,false);
    assert.equal(r.broadcaster_rights_verified,false);
    assert.equal(r.physical_iphone_verified,false);
  }
  assert.deepEqual(calls,[]);
});
test('bounded read-only probe checks only six fixed owned HTTPS assets, never radio providers',async()=>{
  const {calls,fetchFn}=fixture();
  const r=await probeWorldsRadioPublic(origin,{fetchFn,observedAt:fixedTime});
  assert.equal(r.schema,RADIO_PUBLIC_SCHEMA);
  assert.equal(r.status,'verified_readonly_assets');
  assert.equal(r.verified,true);
  assert.equal(r.release_ready,false);
  assert.equal(r.live_systemia_admission_verified,false);
  assert.equal(r.customer_write_performed,false);
  assert.equal(r.audio_played,false);
  assert.equal(r.stream_url_recorded,false);
  assert.equal(r.observed_at_utc,fixedTime());
  assert.equal(Object.keys(r.checks).length,6);
  assert.equal(calls.length,6);
  for(const {url,options} of calls){
    assert.ok(url.startsWith(origin+'/worlds/'));
    assert.equal(options.method,'GET');
    assert.equal(options.redirect,'error');
    assert.equal(options.cache,'no-store');
    assert.equal(options.headers.authorization,undefined);
  }
  assert.equal(calls.some(x=>/radio-browser|\/json\/stations|\/stream/.test(x.url)),false);
});
test('missing or stale radio on any scene blocks verification without hiding other checks',async()=>{
  const {fetchFn}=fixture((path,response)=>{
    if(path==='/worlds/hidden-world/yakima-walk/')return new Response('<html>unrelated scene</html>',{headers:{'content-type':'text/html'}});
  });
  const r=await probeWorldsRadioPublic(origin,{fetchFn});
  assert.equal(r.verified,false);
  assert.equal(r.status,'failed_external_check');
  assert.equal(r.checks.yakima_walk.reason,'missing_expected_radio_integration');
  assert.equal(r.checks.radio_ui.verified,true);
});
test('HTML fallback, redirect and wrong content-type cannot pass as real radio assets',async()=>{
  const cases=[
    {mutate:(path)=>path==='/worlds/world-radio.mjs'?new Response('<html>not deployed</html>',{headers:{'content-type':'text/html'}}):undefined,reason:'unexpected_content_type'},
    {mutate:(path)=>path==='/worlds/world-radio.mjs'?new Response('',{status:404,headers:{'content-type':'text/javascript'}}):undefined,reason:'http_not_200'},
    {mutate:(path)=>path==='/worlds/world-radio.mjs'?new Response('',{status:302,headers:{location:'https://other.example.org/'}}):undefined,reason:'http_not_200'},
    {mutate:(path)=>path==='/worlds/world-radio.mjs'?new Response('x'.repeat(155000),{headers:{'content-type':'text/javascript'}}):undefined,reason:'asset_too_large'},
  ];
  for(const item of cases){
    const {fetchFn}=fixture(item.mutate);
    const r=await probeWorldsRadioPublic(origin,{fetchFn});
    assert.equal(r.verified,false);
    assert.equal(r.checks.radio_ui.reason,item.reason);
  }
});
test('failed fetch becomes explicit incomplete radio evidence without auto-publishing',async()=>{
  const r=await probeWorldsRadioPublic(origin,{fetchFn:async()=>{throw Error('NETWORK_DOWN')}});
  assert.equal(r.verified,false);
  assert.equal(r.status,'failed_external_check');
  assert.equal(r.checks.worlds_page.reason,'unreachable_or_invalid_response');
  assert.equal(r.release_ready,false);
});
