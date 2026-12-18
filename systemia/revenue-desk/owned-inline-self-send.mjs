// Owner-authorized self-only send adapter. No enrollment, scheduler or cold sender.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {verifyMailbox,readPrivateJson,writeBinding} from './owned-gmail-binding.mjs';
import {verifyMime} from './owned-inline-readback.mjs';
import {verifySource} from './owned-draft-review-runner.mjs';
const here=path.dirname(fileURLToPath(import.meta.url));
const fail=c=>{throw Error(c)};
const validNonce=n=>typeof n==='string'&&/^[a-f0-9]{32}$/.test(n);
function imageBytes(s){
 if(typeof s!=='string'||s.length>1398104||!/^[A-Za-z0-9+/]+={0,2}$/.test(s))fail('self_canary_image_hold');
 const b=Buffer.from(s,'base64');
 if(b.toString('base64')!==s||b.length<32||b.length>1048576||!(b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||['GIF87a','GIF89a'].includes(b.subarray(0,6).toString('ascii'))))fail('self_canary_image_hold');
 return b;
}
export function buildRaw(mailbox,nonce,image){
 const script="import runpy,sys,json,base64; m=runpy.run_path(sys.argv[1]); d=json.load(sys.stdin); print(base64.urlsafe_b64encode(m['build_self_canary'](d['mailbox'],d['nonce'],base64.b64decode(d['image']))).decode().rstrip('='))";
 const p=spawnSync('python3',['-I','-c',script,path.join(here,'inline_visual_canary.py')],{input:JSON.stringify({mailbox,nonce,image:image.toString('base64')}),encoding:'utf8',timeout:10000,maxBuffer:4000000});
 if(p.error||p.status!==0)fail('self_canary_build_hold');
 const raw=p.stdout.trim();
 verifyMime(raw,mailbox,nonce,image);
 return raw;
}
export async function sendSelfCanary({accessToken,mailbox,nonce,imageBase64,approval,reserve,record,fetchImpl=globalThis.fetch,clock=Date.now}){
 if(approval!=='SEND_ONE_INTERNAL_CANARY'||typeof accessToken!=='string'||accessToken.length<16||!validNonce(nonce)||typeof reserve!=='function'||typeof record!=='function')fail('self_canary_authority_hold');
 const image=imageBytes(imageBase64);
 const raw=buildRaw(mailbox,nonce,image);
 // The exact access token used for POST must identify the intended self mailbox.
 await verifyMailbox(accessToken,mailbox,fetchImpl);
 const created_at=new Date(clock()).toISOString();
 // Durable exclusive nonce claim before the only possible provider write.
 await reserve({schema:'evercraft.revenue.self-canary-intent.v1',nonce,created_at,state:'provider_outcome_unknown'});
 let response;
 try{response=await fetchImpl('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{method:'POST',headers:{Authorization:'Bearer '+accessToken,Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({raw}),redirect:'error',signal:AbortSignal.timeout(15000)})}catch{fail('self_canary_outcome_unknown')}
 if(!response.ok)fail('self_canary_outcome_unknown');
 let m;try{const s=await response.text();if(s.length>32768)fail('self_canary_outcome_unknown');m=JSON.parse(s)}catch{fail('self_canary_outcome_unknown')}
 if(typeof m?.id!=='string'||!/^[A-Za-z0-9_-]{1,256}$/.test(m.id)||!Array.isArray(m.labelIds)||!m.labelIds.includes('SENT'))fail('self_canary_outcome_unknown');
 await record({schema:'evercraft.revenue.self-canary-manifest.v1',message_id:m.id,nonce,created_at,image_base64:imageBase64});
 return {schema:'evercraft.revenue.self-canary-send.v1',provider_send_response_received:true,sent_label_reported:true,private_readback_manifest_saved:true,customer_send_authority:false,delivery_verified:false,mobile_render_verified:false};
}
async function main(){
 if(process.argv.length!==7||process.argv[2]!=='--owner-approved-self-only'||process.argv[3]!=='SEND_ONE_INTERNAL_CANARY'||process.argv[4]!=='--input')fail('self_canary_usage_hold');
 verifySource(here);
 const input=readPrivateJson(process.argv[5]),dir=process.argv[6];
 if(!validNonce(input?.nonce)||input.schema!=='evercraft.revenue.self-canary-owner-input.v1'||typeof input.access_token!=='string')fail('self_canary_input_hold');
 // The private input is supplied by an owner through a separate authorized
 // grant with profile/read and send scopes. Never use the resident read-only binding.
 if(!path.isAbsolute(dir)||fs.realpathSync(dir)!==dir)fail('self_canary_private_dir_hold');
 const st=fs.lstatSync(dir);
 if(!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o077))fail('self_canary_private_dir_hold');
 const intent=path.join(dir,input.nonce+'.intent.json'),receipt=path.join(dir,input.nonce+'.manifest.json');
 if(fs.existsSync(intent)||fs.existsSync(receipt))fail('self_canary_existing_intent_hold');
 const result=await sendSelfCanary({accessToken:input.access_token,mailbox:input.expected_mailbox,nonce:input.nonce,imageBase64:input.image_base64,approval:process.argv[3],reserve:i=>writeBinding(intent,i),record:m=>writeBinding(receipt,m)});
 console.log(JSON.stringify(result,null,2));
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)main().catch(e=>{
 console.error(JSON.stringify({state:'hold',reason:/^self_canary_[a-z_]+$/.test(e?.message??'')?e.message:'private_binding_or_transport_hold',customer_send_authority:false,automatic_retry:false}));process.exitCode=1;
});
