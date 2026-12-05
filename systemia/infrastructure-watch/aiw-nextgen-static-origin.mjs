#!/usr/bin/env node
// Systemia-owned, opt-in NextGen static AIW origin (not a public TLS edge).
// Publishes only hash-verified public FHWA beta artifacts. No new scheduler,
// external dependencies, private SQLite, DNS/router changes or checkout edits.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import {createHash, randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';

export const AIW_SOURCE_SHA = '270291e8a8c3b32f10ca3f6dc47142e9e3542238';
export const AIW_ARCHIVE_SHA = '47d8da45c45db533cad3556766195e077f62070bd683e5b90f120b01c32e16c7';
export const AIW_BRAND_SHA = '7dc0c40e22ab1a94500a20574820cd66689b5e866b546eafeb29da28c3214472';
export const AIW_RELEASE_NAME = AIW_SOURCE_SHA + '-' + AIW_ARCHIVE_SHA.slice(0,12) + '-evercraft-brand-v2';
export const AIW_PUBLIC_FILES = Object.freeze([
 'index.html','about.html','robots.txt',
 'data/states.json','data/states.geojson','data/wa-summary.json','data/wa-bridges.json',
 'vendor/leaflet.js','vendor/leaflet.css','vendor/LEAFLET-LICENSE',
 'vendor/US-ATLAS-LICENSE'
]);
const VERIFIED = Object.freeze([...AIW_PUBLIC_FILES,'release.json','SHA256SUMS']);
const TYPE = {
 '.html':'text/html; charset=utf-8','.json':'application/json; charset=utf-8',
 '.geojson':'application/geo+json; charset=utf-8','.js':'text/javascript; charset=utf-8',
 '.css':'text/css; charset=utf-8','.txt':'text/plain; charset=utf-8',
};
const sha = data=>createHash('sha256').update(data).digest('hex');
const assert=(v,msg)=>{if(!v)throw Error('aiw_origin_hold:'+msg)};
function isInsideHome(p){
 const root=fs.realpathSync(os.homedir());
 const target=path.resolve(p);
 return target.startsWith(root+path.sep);
}
function readSmall(file,max=10000000){
 const st=fs.lstatSync(file);
 assert(st.isFile()&&!st.isSymbolicLink()&&st.size>0&&st.size<max,'unexpected_public_file');
 return fs.readFileSync(file);
}
function ownedFile(root,name){
 const p=path.join(root,name);
 assert(p.startsWith(root+path.sep),'file_outside_release');
 for(const part of name.split('/')){
  assert(part&&!part.startsWith('.')&&part!=='..','unsafe_public_file_name');
 }
 let check=root;
 for(const part of name.split('/').slice(0,-1)){
  check=path.join(check,part);
  assert(fs.statSync(check).isDirectory()&&!fs.lstatSync(check).isSymbolicLink(),'unsafe_public_dir');
 }
 return p;
}
export function verifyAiWOriginRelease(root){
 assert(typeof root==='string'&&path.isAbsolute(root),'site_root_must_be_absolute');
 assert(isInsideHome(root),'site_root_must_stay_in_owner_home');
 const r=path.resolve(root);
 const st=fs.lstatSync(r);
 assert(st.isDirectory()&&!st.isSymbolicLink(),'site_release_must_not_be_symlink');
 assert(path.basename(r)===AIW_RELEASE_NAME,'wrong_pinned_release');
 const present=[];
 for(const name of VERIFIED){
  const p=ownedFile(r,name);
  present.push([name,readSmall(p)]);
 }
 // Exact static release membership only, no accidental confidential files.
 const seen=new Set();
 function walk(dir){
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
   assert(!entry.isSymbolicLink(),'unexpected_release_symlink');
   const absolute=path.join(dir,entry.name);
   if(entry.isDirectory())walk(absolute);
   else if(entry.isFile())seen.add(path.relative(r,absolute).split(path.sep).join('/'));
   else throw Error('aiw_origin_hold:unexpected_release_member');
  }
 }
 walk(r);
 assert(seen.size===VERIFIED.length&&VERIFIED.every(name=>seen.has(name)),'unexpected_release_members');
 const data=new Map(present);
 assert(sha(data.get('index.html'))===AIW_BRAND_SHA,'branded_html_sha_mismatch');
 const receipt=JSON.parse(data.get('release.json').toString('utf8'));
 const required={schema:'evercraft.aiw.public-beta-static.v1',
  source_commit:AIW_SOURCE_SHA,branding_revision:'evercraft-bridge-compass-20261120',
  national_state_summaries_2025:52,geography_boundaries:56,
  wa_2026_total:8619,wa_2026_poor:403,wa_2026_deep_records:8618,
  public_url_verified:false,national_2026_complete:false};
 for(const [key,value] of Object.entries(required))assert(receipt[key]===value,'wrong_manifest_'+key);
 const manifest=receipt.files;
 assert(manifest&&typeof manifest==='object','missing_manifest_files');
 const checkNames=VERIFIED.filter(x=>!['release.json','SHA256SUMS'].includes(x));
 assert(Object.keys(manifest).length===checkNames.length,'manifest_membership');
 for(const name of checkNames)assert(manifest[name]===sha(data.get(name)),'manifest_sha_'+name);
 const sums=data.get('SHA256SUMS').toString('ascii').trimEnd().split('\n');
 assert(sums.length===VERIFIED.length-1,'checksum_entry_count');
 const checks=new Map();
 for(const line of sums){
  assert(/^[0-9a-f]{64}  [A-Za-z0-9_./-]+$/.test(line),'checksum_line_shape');
  const name=line.slice(66),checksum=line.slice(0,64);
  assert(!checks.has(name)&&data.has(name),'checksum_extra_or_duplicate');
  checks.set(name,checksum);
 }
 for(const name of VERIFIED.filter(x=>x!=='SHA256SUMS'))
  assert(checks.get(name)===sha(data.get(name)),'checksum_file_'+name);
 const states=JSON.parse(data.get('data/states.json').toString('utf8'));
 const geo=JSON.parse(data.get('data/states.geojson').toString('utf8'));
 const wa=JSON.parse(data.get('data/wa-summary.json').toString('utf8'));
 const bridges=JSON.parse(data.get('data/wa-bridges.json').toString('utf8'));
 assert(states.states?.length===52&&geo.features?.length===56,'national_geometry');
 assert(wa.records===8619&&wa.conditions?.P===403&&bridges.bridges?.length===8618,
  'washington_records');
 return {root:r,files:checkNames,fileHashes:Object.fromEntries(checkNames.map(n=>[n,sha(data.get(n))])),
  source_commit:AIW_SOURCE_SHA,index_sha256:AIW_BRAND_SHA,branding_revision:receipt.branding_revision};
}
const prefix='/infrastructure-watch';
const allowed=new Set(AIW_PUBLIC_FILES);
function out(res,status,headers={},body=''){
 res.writeHead(status,headers);
 res.end(body);
}
export function createAiWOriginServer(verified){
 assert(verified&&path.isAbsolute(verified.root),'verified_release_required');
 const exposed={schema:'evercraft.aiw.nextgen-public-origin.v1',service:'american-infrastructure-watch',
  live_public_edge:false,source_commit:AIW_SOURCE_SHA,
  release_index_sha256:AIW_BRAND_SHA,data_vintage:'FHWA 2025 state summaries; WA 2026 deep',
  federal_inspection_records_not_live_hazards:true,external_https_verified:false};
 const headers={
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'X-Frame-Options':'DENY','Permissions-Policy':'geolocation=(), microphone=(), camera=()',
  'Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'Cache-Control':'no-store','Cross-Origin-Resource-Policy':'same-origin'};
 return http.createServer((req,res)=>{
  try{
   if(!['GET','HEAD'].includes(req.method)){
    out(res,405,{Allow:'GET, HEAD','Content-Type':'text/plain',...headers},'Method not allowed');
    return;
   }
   if(!req.url||req.url.length>2048)throw Error('invalid_path');
   const u=new URL(req.url,'http://localhost');
   const raw=u.pathname;
   if(raw===prefix){
    out(res,308,{Location:prefix+'/','Content-Length':'0',...headers});return;
   }
   if(raw==='/health'){
    const body=Buffer.from(JSON.stringify(exposed)+'\n');
    out(res,200,{'Content-Type':'application/json; charset=utf-8',
      'Content-Length':body.length,...headers},req.method==='HEAD'?'':body);return;
   }
   // Preserve ?state=WA deep links; queries never select filesystem paths.
   let rel=raw.startsWith(prefix+'/')?raw.slice(prefix.length+1):raw.startsWith('/')?raw.slice(1):raw;
   rel=decodeURIComponent(rel||'');
   if(!rel)rel='index.html';
   if(!allowed.has(rel))throw Error('not_found');
   const file=ownedFile(verified.root,rel);
   const bytes=readSmall(file);
   assert(sha(bytes)===verified.fileHashes[rel],'file_changed_since_admission');
   const type=TYPE[path.extname(file)]||'text/plain; charset=utf-8';
   out(res,200,{'Content-Type':type,'Content-Length':bytes.length,...headers},
     req.method==='HEAD'?'':bytes);
  }catch(e){
   const changed=String(e?.message||'').startsWith('aiw_origin_hold:');
   out(res,changed?503:404,{'Content-Type':'text/plain; charset=utf-8',...headers},
     req.method==='HEAD'?'':changed?'Verified release unavailable':'Not found');
  }
 });
}
function getArg(flag,fallback=''){
 const idx=process.argv.indexOf(flag);
 return idx<0?fallback:String(process.argv[idx+1]||'');
}
function atomicallyWrite(file,obj){
 const dir=path.dirname(file);
 if(fs.existsSync(dir))assert(!fs.lstatSync(dir).isSymbolicLink(),'unsafe_receipt_dir');
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const temp=file+'.'+process.pid+'.'+randomBytes(4).toString('hex')+'.tmp';
 try{
  fs.writeFileSync(temp,JSON.stringify(obj,null,2)+'\n',{flag:'wx',mode:0o600});
  fs.renameSync(temp,file);
 }finally{if(fs.existsSync(temp))fs.unlinkSync(temp)}
}
async function main(){
 const root=getArg('--site-root');
 const checked=verifyAiWOriginRelease(root);
 console.log('AIW_NEXTGEN_ORIGIN_RELEASE=VERIFIED');
 console.log('release_index_sha256='+checked.index_sha256);
 console.log('source_data_files_untouched=true');
 if(process.argv.includes('--check')){
  console.log('aiw_origin_started=false');
  console.log('windows_firewall_modified=false');
  console.log('public_route_modified=false');
  return;
 }
 const bind=getArg('--bind','127.0.0.1');
 assert(['127.0.0.1','0.0.0.0'].includes(bind),'unsupported_bind_address');
 if(bind==='0.0.0.0')assert(getArg('--admit-wsl-nat-listener')==='true',
  'wsl_interface_binding_requires_explicit_admission');
 const port=Number(getArg('--port','8896'));
 assert(Number.isInteger(port)&&port===8896,'unexpected_origin_port');
 const dir=getArg('--state-dir');
 assert(dir&&path.isAbsolute(dir)&&isInsideHome(dir),'state_dir_must_be_owned_absolute_path');
 const srv=createAiWOriginServer(checked);
 srv.headersTimeout=10000;srv.requestTimeout=10000;srv.keepAliveTimeout=5000;
 await new Promise((resolve,reject)=>{
  srv.once('error',reject);
  srv.listen(port,bind,resolve);
 });
 const receipt={schema:'evercraft.aiw.nextgen-origin-receipt.v1',
  observed_at:new Date().toISOString(),status:'running_local_origin',
  listen_host:bind,listen_port:port,site_root:checked.root,
  index_sha256:AIW_BRAND_SHA,systemia_publication_authorized:false,
  dns_changed:false,router_changed:false,windows_firewall_changed:false,
  public_https_verified:false};
 atomicallyWrite(path.join(dir,'latest.json'),receipt);
 console.log('AIW_NEXTGEN_ORIGIN=LISTENING');
 console.log('bind='+bind+':'+port);
 console.log('external_public_site_migrated=false');
 const stop=()=>srv.close(()=>process.exit(0));
 process.once('SIGINT',stop);process.once('SIGTERM',stop);
}
const script=fileURLToPath(import.meta.url);
if(process.argv[1]&&path.resolve(process.argv[1])===script)
 main().catch(e=>{console.error('AIW_NEXTGEN_ORIGIN_HOLD='+String(e?.message||e).slice(0,220));process.exitCode=1});
