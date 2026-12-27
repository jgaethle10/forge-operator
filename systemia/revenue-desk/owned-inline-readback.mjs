// Exact self-canary provider readback. GET only; no enrollment or provider writes.
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readPrivateJson,desktopClient,refreshBinding} from './owned-gmail-binding.mjs';
import {verifySource} from './owned-draft-review-runner.mjs';
const here=path.dirname(fileURLToPath(import.meta.url));
const fail=code=>{throw Error(code)};
const idOk=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,256}$/.test(x);
const nonceOk=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const cap=6*1024*1024;
// Bounded private manifest reader; leave the pinned OAuth credential reader untouched.
export function readCanaryManifest(file){
 if(typeof file!=='string'||!path.isAbsolute(file))fail('canary_manifest_path_hold');
 const parent=path.dirname(file),dir=fs.lstatSync(parent);
 if(fs.realpathSync(parent)!==parent||!dir.isDirectory()||dir.uid!==process.getuid()||(dir.mode&0o077))fail('canary_manifest_dir_hold');
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const st=fs.fstatSync(fd);
  if(!st.isFile()||st.uid!==process.getuid()||(st.mode&0o077)||st.size>1500000)fail('canary_manifest_file_hold');
  const bytes=fs.readFileSync(fd);
  if(bytes.length!==st.size||bytes.length>1500000)fail('canary_manifest_file_hold');
  return JSON.parse(bytes.toString('utf8'));
 }finally{fs.closeSync(fd)}
}
function imageBytes(x){
 if(typeof x!=='string'||x.length>1398104||!/^[A-Za-z0-9+/]+={0,2}$/.test(x))fail('canary_image_hold');
 const b=Buffer.from(x,'base64');
 if(b.toString('base64')!==x||b.length<32||b.length>1048576||!(b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||['GIF87a','GIF89a'].includes(b.subarray(0,6).toString('ascii'))))fail('canary_image_hold');
 return b;
}
function manifestCheck(m,now){
 if(!m||m.schema!=='evercraft.revenue.self-canary-manifest.v1'||!idOk(m.message_id)||!nonceOk(m.nonce)||typeof m.created_at!=='string'||!m.created_at.endsWith('Z'))fail('canary_manifest_hold');
 const t=Date.parse(m.created_at);
 if(!Number.isFinite(t)||!Number.isFinite(now)||t>now||now-t>86400000)fail('canary_manifest_time_hold');
 return {image:imageBytes(m.image_base64),created:t};
}
export function verifyMime(raw,mailbox,nonce,image){
 const script="import sys,json,base64,runpy; m=runpy.run_path(sys.argv[1]); d=json.load(sys.stdin); print(json.dumps(m['verify_gmail_raw'](d['raw'],d['mailbox'],d['nonce'],base64.b64decode(d['image']))))";
 const p=spawnSync('python3',['-I','-c',script,path.join(here,'inline_visual_canary.py')],{input:JSON.stringify({raw,mailbox,nonce,image:image.toString('base64')}),encoding:'utf8',timeout:10000,maxBuffer:16384});
 if(p.error||p.status!==0)fail('canary_mime_hold');
 let result;try{result=JSON.parse(p.stdout)}catch{fail('canary_mime_hold')}
 if(result?.schema!=='evercraft.revenue.inline-self-canary.v1'||result.mime_verified!==true||result.image_sha256!==createHash('sha256').update(image).digest('hex')||result.send_authority!==false||result.mobile_render_verified!==false||result.provider_origin_verified!==false)fail('canary_mime_hold');
 return result;
}
export async function readSelfCanary({accessToken,mailbox,manifest,fetchImpl=globalThis.fetch,now=Date.now()}){
 if(typeof accessToken!=='string'||accessToken.length<16||typeof mailbox!=='string'||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mailbox))fail('canary_binding_hold');
 const {image,created}=manifestCheck(manifest,now);
 const url=new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages/'+manifest.message_id);
 url.searchParams.set('format','raw');
 const response=await fetchImpl(url,{method:'GET',headers:{Authorization:'Bearer '+accessToken,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!response.ok||!response.body)fail('canary_provider_hold');
 const reader=response.body.getReader(),chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>cap)fail('canary_provider_size_hold');chunks.push(Buffer.from(value));}}finally{await reader.cancel()}
 let m;try{m=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{fail('canary_provider_json_hold')}
 const t=Number(m?.internalDate);
 if(m?.id!==manifest.message_id||!Array.isArray(m.labelIds)||!m.labelIds.includes('SENT')||m.labelIds.some(x=>['DRAFT','TRASH','SPAM'].includes(x))||typeof m.raw!=='string')fail('canary_provider_identity_hold');
 // Gmail may round internalDate to a whole second. Keep exact ID, nonce and digest checks.
 if(typeof m.internalDate!=='string'||!/^\d{1,16}$/.test(m.internalDate)||!Number.isSafeInteger(t)||t<Math.floor(created/1000)*1000||t>now+60000)fail('canary_provider_identity_hold_timestamp');
 const mime=verifyMime(m.raw,mailbox,manifest.nonce,image);
 return {schema:'evercraft.revenue.owned-inline-readback.v1',gmail_response_checked:true,exact_message_id_matched:true,sent_label_verified:true,mime_verified:true,image_sha256:mime.image_sha256,provider_write_performed:false,send_authority:false,mobile_render_verified:false,delivery_verified:false};
}
async function main(){
 if(process.argv.length!==4||process.argv[2]!=='--manifest')fail('canary_usage_hold');
 verifySource(here);
 const manifest=readCanaryManifest(process.argv[3]);
 manifestCheck(manifest,Date.now());
 const root=path.join(os.homedir(),'.local/state/evercraft-revenue-desk/.secrets');
 const client=desktopClient(readPrivateJson(path.join(root,'gmail-desktop-client.json')));
 const binding=readPrivateJson(path.join(root,'gmail-readonly-binding.json'));
 const token=await refreshBinding({client,binding,expectedMailbox:binding.expected_mailbox});
 const receipt=await readSelfCanary({accessToken:token,mailbox:binding.expected_mailbox,manifest});
 console.log(JSON.stringify({...receipt,owned_mailbox_identity_verified:true},null,2));
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)main().catch(e=>{
 console.error(JSON.stringify({state:'hold',reason:/^canary_[a-z_]+$/.test(e?.message??'')?e.message:'private_binding_or_transport_hold',send_authority:false}));process.exitCode=1;
});
