// Owner-private, GET-only legacy archive retrieval. No provider writes or native import.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {desktopClient,readPrivateJson,refreshBinding} from './owned-gmail-binding.mjs';
import {SOURCE_ENTITIES,reviewLegacyCommercialHistory} from '../migrations/base44-exit/commercial-history-review.mjs';
const marker='PRIVATE EVERCRAFT SOURCE TRANSFER ONLY. DO NOT SEND.\n';
const prefix='Evercraft private legacy archive handoff 20261215';
const hash=x=>createHash('sha256').update(x).digest('hex');
const check=(ok,reason)=>{if(!ok)throw Error(reason)};
const idOk=x=>typeof x==='string'&&/^[a-f0-9]{1,64}$/.test(x);
const digestOk=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const base='https://gmail.googleapis.com/gmail/v1/users/me/messages/';
async function jsonGet(url,token,fetchImpl){
 const r=await fetchImpl(url,{method:'GET',headers:{Authorization:'Bearer '+token,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(30000)});
 check(r.ok&&r.body,'provider_read_hold');
 const reader=r.body.getReader(),chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;check(size<=4000000,'response_size_hold');chunks.push(Buffer.from(value))}}
 finally{await reader.cancel()}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export async function readLegacyDraft({id,subject,digest,mailbox,token,fetchImpl=globalThis.fetch}){
 check(idOk(id)&&digestOk(digest),'draft_spec_hold');
 const url=base+encodeURIComponent(id),m=await jsonGet(url+'?format=full',token,fetchImpl);
 check(m.id===id&&Array.isArray(m.labelIds)&&m.labelIds.includes('DRAFT')&&!m.labelIds.some(x=>['SENT','TRASH','SPAM'].includes(x))&&Array.isArray(m.payload?.headers),'draft_state_hold');
 const values=name=>m.payload.headers.filter(h=>String(h.name).toLowerCase()===name).map(h=>h.value);
 check(values('to').length===1&&String(values('to')[0]).trim().toLowerCase()===mailbox.toLowerCase()&&!['cc','bcc','resent-to','resent-cc','resent-bcc'].some(h=>values(h).length),'recipient_hold');
 check(values('subject').length===1&&values('subject')[0]===subject,'subject_hold');
 const pending=[m.payload],plain=[];let visited=0;
 while(pending.length){const p=pending.pop();check(p&&typeof p==='object'&&++visited<=128&&(p.parts===undefined||Array.isArray(p.parts)),'mime_tree_hold');if(p.mimeType==='text/plain'&&!p.filename)plain.push(p);pending.push(...(p.parts||[]));check(pending.length<=128,'mime_tree_hold')}
 check(plain.length===1&&plain[0].body,'plain_body_hold');
 let data=plain[0].body.data;
 if(!data){const attachment=plain[0].body.attachmentId;check(typeof attachment==='string'&&/^[A-Za-z0-9_-]{1,1024}$/.test(attachment),'body_missing');data=(await jsonGet(url+'/attachments/'+encodeURIComponent(attachment),token,fetchImpl)).data}
 check(typeof data==='string'&&data.length<=4000000&&/^[A-Za-z0-9_-]+={0,2}$/.test(data),'body_encoding_hold');
 const bytes=Buffer.from(data,'base64url');
 check(bytes.toString('base64url')===data.replace(/=+$/,''),'body_encoding_hold');
 const body=new TextDecoder('utf-8',{fatal:true}).decode(bytes).replace(/\r\n/g,'\n').trim();
 check(hash(body)===digest&&body.startsWith(marker),'integrity_hold');
 return JSON.parse(body.slice(marker.length));
}
export async function recoverLegacyArchive({manifestId,manifestHash,mailbox,token,fetchImpl=globalThis.fetch,now=Date.now()}){
 const read=(id,subject,digest)=>readLegacyDraft({id,subject,digest,mailbox,token,fetchImpl});
 const manifest=await read(manifestId,prefix+' | MANIFEST',manifestHash);
 check(manifest.schema==='evercraft.migration.legacy-draft-manifest.v1'&&typeof manifest.archive_id==='string'&&manifest.archive_id.length>0&&manifest.rows===1223&&manifest.parts===51&&Array.isArray(manifest.drafts)&&manifest.drafts.length===15&&new Set(manifest.drafts.map(d=>d.message_id)).size===15&&manifest.source_counts&&Object.keys(manifest.source_counts).length===8,'manifest_hold');
 const groups=new Map();
 for(const d of manifest.drafts){
  check(Object.hasOwn(SOURCE_ENTITIES,d.entity_name)&&Number.isSafeInteger(d.first_part)&&Number.isSafeInteger(d.last_part)&&d.first_part>=1&&d.last_part>=d.first_part&&d.last_part<=51&&d.subject===prefix+' | '+d.entity_name+' | '+String(d.first_part).padStart(2,'0')+'-'+String(d.last_part).padStart(2,'0'),'draft_manifest_hold');
  const x=await read(d.message_id,d.subject,d.sha256);
  check(x.schema==='evercraft.migration.legacy-draft-transfer.v1'&&x.archive_id===manifest.archive_id&&x.entity_name===d.entity_name&&x.first_part===d.first_part&&x.last_part===d.last_part&&Array.isArray(x.chunks)&&x.chunks.length===d.last_part-d.first_part+1,'archive_binding_hold');
  for(const [i,c] of x.chunks.entries()){
   check(c.schema==='evercraft.migration.base44-commercial-chunk.v1'&&c.entity_name===d.entity_name&&c.app_id===SOURCE_ENTITIES[c.entity_name]&&c.part===d.first_part+i&&Array.isArray(c.rows),'source_binding_hold');
   if(!groups.has(c.entity_name))groups.set(c.entity_name,[]);groups.get(c.entity_name).push(c);
  }
 }
 let totalRows=0,totalParts=0;const sources=[];
 for(const [entity,appId] of Object.entries(SOURCE_ENTITIES)){
  const chunks=groups.get(entity),expected=manifest.source_counts[entity];
  check(Array.isArray(chunks)&&Number.isSafeInteger(expected)&&expected>=0&&expected<500,'collection_missing');
  chunks.sort((a,b)=>a.part-b.part);
  check(chunks.every((c,i)=>c.part===i+1&&c.parts===chunks.length&&c.count===expected&&c.limit===500&&c.skip===0),'chunk_coverage_hold');
  const rows=chunks.flatMap(c=>c.rows);
  check(rows.length===expected&&new Set(rows.map(r=>r.id)).size===expected,'record_coverage_hold');
  totalRows+=rows.length;totalParts+=chunks.length;
  sources.push({app_id:appId,entity_name:entity,count:rows.length,limit:500,skip:0,listing_exhausted:true,rows});
 }
 check(groups.size===8&&totalRows===1223&&totalParts===51,'archive_coverage_hold');
 const snapshot={schema:'evercraft.migration.base44-commercial-history.v1',observed_at:manifest.observed_at,read_only:true,sources};
 const review=reviewLegacyCommercialHistory(snapshot,{now});
 return {snapshot,manifest,review};
}
export function saveLegacyArchive({out,snapshot,manifest,review}){
 const parent=path.dirname(out),st=fs.lstatSync(parent);
 check(path.isAbsolute(out)&&path.normalize(out)===out&&fs.realpathSync(parent)===parent&&st.isDirectory()&&st.uid===process.getuid()&&!(st.mode&0o077)&&!fs.existsSync(out),'private_output_hold');
 const tmp=fs.mkdtempSync(path.join(parent,'.legacy-stage-'));
 try{
  const bytes=JSON.stringify(snapshot),digest=hash(bytes);
  const save=(name,data)=>{const fd=fs.openSync(path.join(tmp,name),'wx',0o600);try{fs.writeFileSync(fd,data);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}};
  save('snapshot.json',bytes);save('manifest.json',JSON.stringify(manifest));
  save('review.json',JSON.stringify({...review,snapshot_sha256:digest},null,2));
  // Exclusive final directory prevents overwriting a previous recovery.
  fs.mkdirSync(out,{mode:0o700});
  for(const name of ['snapshot.json','manifest.json','review.json'])fs.linkSync(path.join(tmp,name),path.join(out,name));
  return {...review,recovered_records:manifest.rows,verified_chunks:manifest.parts,verified_data_drafts:manifest.drafts.length,private_snapshot_saved:true,snapshot_sha256:digest,email_sent:false,native_ledger_mutated:false};
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
async function main(){
 check(process.argv.length===4&&idOk(process.argv[2])&&digestOk(process.argv[3]),'usage_hold');
 const desk=path.join(os.homedir(),'.local/state/evercraft-revenue-desk'),out=path.join(desk,'legacy-recovery-20261215'),secrets=path.join(desk,'.secrets');
 check(!fs.existsSync(out),'existing_recovery_hold');
 const client=desktopClient(readPrivateJson(path.join(secrets,'gmail-desktop-client.json')));
 const binding=readPrivateJson(path.join(secrets,'gmail-readonly-binding.json'));
 const mailbox=binding.expected_mailbox;
 const token=await refreshBinding({client,binding,expectedMailbox:mailbox,requireExplicitScope:true});
 const result=await recoverLegacyArchive({manifestId:process.argv[2],manifestHash:process.argv[3],mailbox,token});
 console.log(JSON.stringify(saveLegacyArchive({out,...result}),null,2));
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error(JSON.stringify({state:'hold',reason:/^[a-z_]{1,100}$/.test(e.message)?e.message:'private_transfer_hold',send_authority:false}));process.exitCode=1});
