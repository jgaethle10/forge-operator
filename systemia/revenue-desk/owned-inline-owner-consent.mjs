// Interactive owner-only canary. Temporary send grant stays in memory.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {randomBytes,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {desktopClient,readPrivateJson,writeBinding,callbackCode,refreshBinding} from './owned-gmail-binding.mjs';
import {sendSelfCanary} from './owned-inline-self-send.mjs';
import {readSelfCanary} from './owned-inline-readback.mjs';
import {verifySource} from './owned-draft-review-runner.mjs';
const here=path.dirname(fileURLToPath(import.meta.url));
const scopes=['https://www.googleapis.com/auth/gmail.metadata','https://www.googleapis.com/auth/gmail.send'];
const fail=c=>{throw Error(c)};
// Owner-approved reuse of the resident desktop client, not its refresh token.
export function existingClient(config){return desktopClient(config)}
export async function verifyResidentReadonly({client,binding,mailbox,fetchImpl=fetch}){
 return refreshBinding({client,binding,expectedMailbox:mailbox,fetchImpl,requireExplicitScope:true});
}
export function consentRequest({client,mailbox,redirect,state=randomBytes(32).toString('base64url'),verifier=randomBytes(48).toString('base64url')}){
 if(!/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}\/callback$/.test(redirect)||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mailbox)||typeof state!=='string'||!/^[A-Za-z0-9_-]{32,128}$/.test(state)||typeof verifier!=='string'||!/^[A-Za-z0-9_-]{43,128}$/.test(verifier))fail('canary_consent_input_hold');
 const u=new URL('https://accounts.google.com/o/oauth2/v2/auth');
 u.search=new URLSearchParams({client_id:client.id,redirect_uri:redirect,response_type:'code',scope:scopes.join(' '),access_type:'online',prompt:'consent',include_granted_scopes:'false',state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',login_hint:mailbox}).toString();
 return {url:u.toString(),state,verifier,redirect};
}
export async function exchange({client,request,code,fetchImpl=fetch}){
 if(typeof code!=='string'||!code||code.length>4096||/[\r\n\0]/.test(code))fail('canary_code_hold');
 const r=await fetchImpl('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:client.id,client_secret:client.secret,code,code_verifier:request.verifier,redirect_uri:request.redirect,grant_type:'authorization_code'}),redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!r.ok)fail('canary_consent_exchange_hold');
 const t=await r.json();
 if(typeof t.access_token!=='string'||t.access_token.length<16||String(t.token_type).toLowerCase()!=='bearer'||!Number.isFinite(t.expires_in)||t.expires_in<60||t.refresh_token||typeof t.scope!=='string'||t.scope.trim().split(/\s+/).sort().join(' ')!==scopes.join(' '))fail('canary_grant_scope_hold');
 return t.access_token;
}
async function consent(client,mailbox){
 let request,resolve,reject;
 const result=new Promise((a,b)=>{resolve=a;reject=b});
 const server=http.createServer((req,res)=>{
  let p={accepted:false};
  try{if(request&&req.method==='GET')p=callbackCode(req.url,request.state)}catch{}
  res.writeHead(p.accepted?200:400,{'content-type':'text/plain; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','connection':'close'});
  res.end(p.accepted?'Return to your own terminal.':'Invalid callback.');
  if(p.error)reject(Error('canary_consent_denied'));else if(p.accepted)resolve(p.code);
 });
 await new Promise((a,b)=>{server.once('error',b);server.listen(0,'127.0.0.1',a)});
 const timer=setTimeout(()=>reject(Error('canary_consent_timeout')),300000);
 try{
  request=consentRequest({client,mailbox,redirect:'http://127.0.0.1:'+server.address().port+'/callback'});
  console.log('Open this Google consent URL in a browser on this same computer. Do not share the callback URL or tokens:\n'+request.url);
  return await exchange({client,request,code:await result});
 }finally{clearTimeout(timer);server.closeAllConnections();await new Promise(a=>server.close(a))}
}
// Visible, deterministic internal test card; not a one-pixel fixture.
export function visual(){
 const p=spawnSync('python3',['-I','-c',String.raw`import struct,zlib,base64
w,h=320,160
def pixel(x,y):
    if 12<=x<308 and 12<=y<148:
        if 26<=x<147 and 29<=y<131: return bytes((29,84,110))
        if 173<=x<294 and 29<=y<131: return bytes((24,142,110))
        if 153<=x<167 and 76<=y<84: return bytes((235,245,255))
        if 38<=x<135 and y in range(52,57): return bytes((29,84,110))
        return bytes((35,45,60))
    return bytes((15,23,42))
def chunk(t,b): return struct.pack('>I',len(b))+t+b+struct.pack('>I',zlib.crc32(t+b)&0xffffffff)
raw=b''.join(b'\0'+b''.join(pixel(x,y) for x in range(w)) for y in range(h))
png=b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(raw,9))+chunk(b'IEND',b'')
print(base64.b64encode(png).decode())`],{encoding:'utf8',timeout:10000,maxBuffer:32000});
 if(p.status!==0||p.error)fail('canary_visual_hold');
 return p.stdout.trim();
}
async function main(){
 if(process.argv.length!==4||process.argv[2]!=='--approve-one-self-send'||process.argv[3]!=='SEND_ONE_INTERNAL_CANARY')fail('canary_owner_approval_required');
 verifySource(here);
 const root=path.join(os.homedir(),'.local/state/evercraft-revenue-desk/.secrets');
 const readConfig=readPrivateJson(path.join(root,'gmail-desktop-client.json'));
 const bindingFile=path.join(root,'gmail-readonly-binding.json');
 const binding=readPrivateJson(bindingFile);
 const readClient=existingClient(readConfig);
 const mailbox=binding.expected_mailbox;
 const sameBinding=()=>{if(JSON.stringify(readPrivateJson(bindingFile))!==JSON.stringify(binding))fail('canary_resident_binding_changed')};
 const resident=async()=>{sameBinding();const token=await verifyResidentReadonly({client:readClient,binding,mailbox});sameBinding();return token};
 // Require an explicitly reported exact read-only scope, not an inferred one.
 await resident();
 console.log(JSON.stringify({state:'resident_readonly_preflight_verified',same_client_reuse:true,send_authority:false}));
 const dir=path.join(root,'inline-canary-one-shot');
 try{fs.mkdirSync(dir,{mode:0o700})}catch(e){if(e.code!=='EEXIST')throw e}
 const st=fs.lstatSync(dir);
 if(fs.realpathSync(dir)!==dir||!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o077))fail('canary_private_dir_hold');
 const intent=path.join(dir,'intent.json'),receipt=path.join(dir,'manifest.json');
 if(fs.existsSync(intent)||fs.existsSync(receipt))fail('canary_prior_intent_hold');
 const nonce=randomBytes(16).toString('hex'),imageBase64=visual();
 const token=await consent(readClient,mailbox);
 // Same-project consent can affect existing grants. Hold before POST if the
 // resident grant changed, lost its explicit readonly scope, or stopped working.
 await resident();
 console.log(JSON.stringify({state:'resident_readonly_after_consent_verified',customer_send_authority:false}));
 await sendSelfCanary({accessToken:token,mailbox,nonce,imageBase64,approval:process.argv[3],reserve:i=>writeBinding(intent,i),record:m=>writeBinding(receipt,m)});
 console.log(JSON.stringify({state:'self_send_provider_response_saved',customer_send_authority:false,mobile_render_verified:false}));
 const readToken=await resident();
 const result=await readSelfCanary({accessToken:readToken,mailbox,manifest:readPrivateJson(receipt)});
 console.log(JSON.stringify({...result,independent_readonly_binding_used:true,resident_readonly_scope_explicitly_verified:true,same_client_reuse:true,temporary_send_token_persisted:false},null,2));
 console.log('Open Gmail on your phone and inspect the latest Evercraft internal inline canary. The visible card should contain blue and green rectangles; no attachment opening required.');
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)main().catch(e=>{
 console.error(JSON.stringify({state:'hold',reason:/^canary_[a-z_]+$/.test(e?.message??'')?e.message:'private_binding_or_transport_hold',automatic_retry:false,customer_send_authority:false}));process.exitCode=1;
});
