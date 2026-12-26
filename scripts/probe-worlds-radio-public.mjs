// Worlds Radio external release evidence: fixed paths, owned HTTPS only, no audio requests.
// This is read-only asset verification, NOT a public release or broadcaster-rights grant.
import {checkWorldsOrigin} from './probe-worlds-public.mjs';

export const RADIO_PUBLIC_SCHEMA='evercraft.worlds.radio.external-assets.v1';
const FILES=Object.freeze([
  {name:'worlds_page',path:'/worlds/',kind:'html',tokens:['./world-radio.css','./world-radio.mjs']},
  {name:'yakima_walk',path:'/worlds/hidden-world/yakima-walk/',kind:'html',tokens:['../../world-radio.css','../../world-radio.mjs']},
  {name:'yakima_standalone',path:'/worlds/hidden-world/yakima-standalone.html',kind:'html',tokens:['../world-radio.css','../world-radio.mjs']},
  {name:'radio_ui',path:'/worlds/world-radio.mjs',kind:'script',tokens:['RADIO_BROWSER_MIRRORS','Test sound on this device','PRESENT-DAY']},
  {name:'radio_core',path:'/worlds/world-radio-core.mjs',kind:'script',tokens:['normalizeRadioStations','radioQuery']},
  {name:'radio_style',path:'/worlds/world-radio.css',kind:'css',tokens:['.world-radio-panel','.wr-mini','.wr-device-check']}
]);
const fail=(reason,extra={})=>({verified:false,reason,...extra});
const EXPECTED={
  html:/^text\/html(?:\s*;|$)/i,
  script:/^(?:text|application)\/(?:javascript|ecmascript|x-javascript)(?:\s*;|$)/i,
  css:/^text\/css(?:\s*;|$)/i
};
async function boundedText(response,maxBytes=350000){
  const length=Number(response.headers?.get?.('content-length')||0);
  if(length>maxBytes)throw Error('asset_too_large');
  if(!response.body?.getReader){
    const text=await response.text();
    if(Buffer.byteLength(text)>maxBytes)throw Error('asset_too_large');
    return text;
  }
  const reader=response.body.getReader();
  const chunks=[];let size=0;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>maxBytes)throw Error('asset_too_large');
      chunks.push(value);
    }
  }finally{await reader.cancel().catch(()=>{});}
  return new TextDecoder().decode(Buffer.concat(chunks.map(x=>Buffer.from(x))));
}
export async function probeWorldsRadioPublic(rawOrigin,{
  fetchFn=fetch,observedAt=()=>new Date().toISOString()
}={}){
  const base={schema:RADIO_PUBLIC_SCHEMA,observed_at_utc:observedAt(),
    mode:'read_only',verified:false,release_ready:false,
    broadcaster_rights_verified:false,physical_iphone_verified:false,
    live_systemia_admission_verified:false,customer_write_performed:false,
    audio_played:false,stream_url_recorded:false,checks:{}};
  if(!rawOrigin||!String(rawOrigin).trim())return {...base,status:'blocked_no_origin',origin:null,reason:'owned_https_origin_unconfigured'};
  let origin;
  try{origin=checkWorldsOrigin(String(rawOrigin));}
  catch{return {...base,status:'blocked_invalid_origin',origin:null,reason:'owned_https_origin_invalid'};}
  for(const file of FILES){
    const outcome=await (async()=>{
      try{
        const response=await fetchFn(origin+file.path,{
          method:'GET',redirect:'error',cache:'no-store',
          headers:{accept:file.kind==='html'?'text/html':file.kind==='css'?'text/css':'text/javascript'},
          signal:AbortSignal.timeout(10000)
        });
        if(response.status!==200)return fail('http_not_200',{http_status:response.status});
        if(!EXPECTED[file.kind].test(response.headers?.get?.('content-type')||''))return fail('unexpected_content_type');
        const text=await boundedText(response,file.kind==='html'?350000:150000);
        if(!file.tokens.every(token=>text.includes(token)))return fail('missing_expected_radio_integration');
        return {verified:true};
      }catch(error){
        const name=String(error?.message||error?.name||'request_failed');
        return fail(name==='asset_too_large'?'asset_too_large':'unreachable_or_invalid_response');
      }
    })();
    base.checks[file.name]=outcome;
  }
  const verified=Object.values(base.checks).every(x=>x.verified===true);
  return {...base,origin,verified,status:verified?'verified_readonly_assets':'failed_external_check'};
}

if(process.argv[1]?.endsWith('probe-worlds-radio-public.mjs')){
  const origin=process.argv[2]||process.env.WORLDS_ORIGIN||'';
  probeWorldsRadioPublic(origin).then(report=>{
    process.stdout.write(JSON.stringify(report,null,2)+'\n');
    if(['failed_external_check','blocked_invalid_origin'].includes(report.status))process.exitCode=1;
  }).catch(()=>{process.stdout.write(JSON.stringify({
    schema:RADIO_PUBLIC_SCHEMA,status:'probe_exception',verified:false,release_ready:false
  })+'\n');process.exitCode=1;});
}
