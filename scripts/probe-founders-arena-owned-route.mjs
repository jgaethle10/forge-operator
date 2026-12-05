#!/usr/bin/env node
// Read-only release gate; no writes or service changes.
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
const route='/worlds/founders-arena/';
const path='public'+route+'index.html';
const expected='739d6acbbfb01e26ea25d017524c10463abea3cd';
const sha=x=>createHash('sha256').update(x).digest('hex');
const blob=x=>createHash('sha1').update('blob '+x.length+'\0').update(x).digest('hex');
const bytes=await readFile(new URL('../'+path,import.meta.url));
if(blob(bytes)!==expected)throw Error('unexpected release blob');
const localOnly=process.argv.includes('--local-only');
const result={schema:'evercraft.founders-arena.release-probe.v1',source_sha256:sha(bytes),source_blob:expected,observed_at:new Date().toISOString(),physical_safari_verified:false,release_authorized:false};
for(const [key,origin] of [['local','http://127.0.0.1:8788'],['public','https://worlds.systemiacommandcenters.com']]){
 if(key==='public'&&localOnly)continue;
 try{
 const r=await fetch(origin+route,{redirect:'error',signal:AbortSignal.timeout(10000),headers:{'cache-control':'no-cache'}});
 const body=Buffer.from(await r.arrayBuffer());
 const mime=r.headers.get('content-type')||'';
 const csp=r.headers.get('content-security-policy')||'';
 result[key]={status:r.status,mime,sha256:sha(body),byte_match:body.equals(bytes),header_csp_present:!!csp,header_csp:csp,passed:r.status===200&&/^text\/html(?:;|$)/i.test(mime)&&body.equals(bytes)};
 }catch(e){result[key]={passed:false,error:String(e.message).slice(0,160)}}
}
result.hosted_bytes_verified=!!(result.local?.passed&&result.public?.passed);
console.log(JSON.stringify(result,null,2));
if(localOnly?!result.local?.passed:!result.hosted_bytes_verified)process.exitCode=1;
