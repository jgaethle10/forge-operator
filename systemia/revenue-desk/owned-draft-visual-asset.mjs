// Owner-private Gmail draft asset retrieval. GET only. Never sends or edits mail.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {desktopClient,readPrivateJson,refreshBinding,verifyMailbox} from './owned-gmail-binding.mjs';
import {verifySource} from './owned-draft-review-runner.mjs';
import {buildRaw} from './owned-inline-self-send.mjs';

const fail=code=>{throw Error(code)};
const max=1048576;
const idOk=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,1024}$/.test(x);
const hash=b=>createHash('sha256').update(b).digest('hex');
const base='https://gmail.googleapis.com/gmail/v1/users/me/messages/';
function specCheck(s){
 if(!s||s.schema!=='evercraft.revenue.private-draft-asset.v1'||!idOk(s.message_id)||typeof s.filename!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}\.gif$/i.test(s.filename)||!Number.isSafeInteger(s.bytes)||s.bytes<32||s.bytes>max||typeof s.sha256!=='string'||!/^[a-f0-9]{64}$/.test(s.sha256))fail('asset_spec_hold');
}
async function jsonGet(url,token,fetchImpl){
 const r=await fetchImpl(url,{method:'GET',headers:{Authorization:'Bearer '+token,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(30000)});
 if(!r.ok||!r.body)fail('asset_provider_hold');
 const reader=r.body.getReader(),chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4*1024*1024)fail('asset_response_size_hold');chunks.push(Buffer.from(value));}}
 finally{await reader.cancel()}
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{fail('asset_provider_json_hold')}
}
function walk(root){
 const pending=[root],parts=[];
 while(pending.length){
  const p=pending.pop();
  if(!p||typeof p!=='object'||parts.length>=128||p.parts!==undefined&&!Array.isArray(p.parts))fail('asset_mime_tree_hold');
  parts.push(p);pending.push(...(p.parts||[]));
  if(pending.length>128)fail('asset_mime_tree_hold');
 }
 return parts;
}
function headerValues(payload,name){
 return (payload.headers||[]).filter(h=>String(h.name).toLowerCase()===name).map(h=>h.value);
}
export async function recoverPrivateDraftAsset({accessToken,mailbox,spec,fetchImpl=globalThis.fetch}={}){
 specCheck(spec);
 if(typeof accessToken!=='string'||accessToken.length<16||typeof mailbox!=='string'||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mailbox))fail('asset_binding_hold');
 await verifyMailbox(accessToken,mailbox,fetchImpl);
 const url=base+encodeURIComponent(spec.message_id);
 const msg=await jsonGet(url+'?format=full',accessToken,fetchImpl);
 if(msg?.id!==spec.message_id||!Array.isArray(msg.labelIds)||!msg.labelIds.includes('DRAFT')||msg.labelIds.some(x=>['SENT','TRASH','SPAM'].includes(x))||!Array.isArray(msg.payload?.headers))fail('asset_draft_identity_hold');
 const to=headerValues(msg.payload,'to');
 if(to.length!==1||typeof to[0]!=='string'||to[0].trim().toLowerCase()!==mailbox.toLowerCase()||['cc','bcc','resent-to','resent-cc','resent-bcc'].some(h=>headerValues(msg.payload,h).length))fail('asset_draft_recipient_hold');
 const matches=walk(msg.payload).filter(p=>p.filename===spec.filename&&p.mimeType==='image/gif');
 if(matches.length!==1)fail('asset_part_identity_hold');
 const part=matches[0],body=part.body;
 if(!body||body.size!==spec.bytes)fail('asset_declared_size_hold');
 let encoded=body.data;
 if(encoded===undefined||encoded===null||encoded===''){
  if(!idOk(body.attachmentId))fail('asset_attachment_id_hold');
  const a=await jsonGet(url+'/attachments/'+encodeURIComponent(body.attachmentId),accessToken,fetchImpl);
  if(a.size!==spec.bytes)fail('asset_declared_size_hold');
  encoded=a.data;
 }
 if(typeof encoded!=='string'||encoded.length>1398104||!/^[A-Za-z0-9_-]+={0,2}$/.test(encoded))fail('asset_encoding_hold');
 const bytes=Buffer.from(encoded,'base64url');
 if(bytes.toString('base64url')!==encoded.replace(/=+$/,'')||bytes.length!==spec.bytes||hash(bytes)!==spec.sha256||!['GIF87a','GIF89a'].includes(bytes.subarray(0,6).toString('ascii')))fail('asset_integrity_hold');
 // Reuse actual MIME builder for the existing structural animated-GIF checks.
 buildRaw(mailbox,'0'.repeat(32),bytes);
 return {bytes,receipt:{schema:'evercraft.revenue.private-draft-asset-receipt.v1',asset_sha256:spec.sha256,asset_bytes:bytes.length,mailbox_verified:true,asset_verified:true,provider_write_performed:false,send_authority:false,manual_download_required:false}};
}
function privateOutput(file,bytes){
 if(typeof file!=='string'||!path.isAbsolute(file)||path.normalize(file)!==file)fail('asset_output_path_hold');
 const dir=path.dirname(file),st=fs.lstatSync(dir);
 if(fs.realpathSync(dir)!==dir||!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o077))fail('asset_output_dir_hold');
 const fd=fs.openSync(file,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL|fs.constants.O_NOFOLLOW,0o600);
 try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
async function main(){
 if(process.argv.length!==6||process.argv[2]!=='--spec'||process.argv[4]!=='--out')fail('asset_usage_hold');
 verifySource(path.dirname(fileURLToPath(import.meta.url)));
 const spec=readPrivateJson(process.argv[3]);specCheck(spec);
 const root=path.join(os.homedir(),'.local/state/evercraft-revenue-desk/.secrets');
 const client=desktopClient(readPrivateJson(path.join(root,'gmail-desktop-client.json')));
 const binding=readPrivateJson(path.join(root,'gmail-readonly-binding.json'));
 const token=await refreshBinding({client,binding,expectedMailbox:binding.expected_mailbox,requireExplicitScope:true});
 const result=await recoverPrivateDraftAsset({accessToken:token,mailbox:binding.expected_mailbox,spec});
 privateOutput(process.argv[5],result.bytes);
 console.log(JSON.stringify(result.receipt,null,2));
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)main().catch(e=>{
 console.error(JSON.stringify({state:'hold',reason:/^(asset|gmail|self_canary|canary)_[a-z_]+$/.test(e?.message??'')?e.message:'asset_private_input_hold',send_authority:false,provider_write_performed:false}));process.exitCode=1;
});
