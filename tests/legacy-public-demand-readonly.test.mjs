import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {auditLegacyPublicDemand,parseRuntimeBindings} from '../systemia/organism/legacy-public-demand-readonly.mjs';

const sha=v=>createHash('sha256').update(v).digest('hex');
const flags={qualified:false,contact_authorized:false,execution_authorized:false,send_performed:false};
function setup(t,{withReceipt=false,state='commercial_review_required'}={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'legacy-demand-audit-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 for(const folder of ['captures','document-cycle-receipts','source-refresh-receipts'])
  fs.mkdirSync(path.join(root,folder),{mode:0o700});
 const source='https://www.susta.org/contact/rfp/';
 const url='https://www.susta.org/approved.pdf';
 const text='Fictional procurement document for isolated regression.';
 const parent=Buffer.from(JSON.stringify({capture:{source_url:source,
  state:'captured_requires_research',text,text_sha256:sha(text),
  document_pointers:[{url,status:'unverified_document_pointer'}],
  qualified:false,contact_authorized:false,execution_authorized:false}}));
 const parentKey='a'.repeat(64),parentSha=sha(parent);
 fs.writeFileSync(path.join(root,'captures',parentKey+'.json'),parent,{mode:0o600});
 const inbox=Buffer.from(JSON.stringify({schema:'evercraft.public-demand.document-inbox.v1',
  captures:[{key:parentKey,sha256:parentSha,indices:[0]}]}));
 fs.writeFileSync(path.join(root,'document-inbox.json'),inbox,{mode:0o600});
 const job={url,parent_receipt_sha256:parentSha,parent_source:source},key=sha(JSON.stringify(job));
 if(withReceipt)fs.writeFileSync(path.join(root,'document-cycle-receipts',key+'.json'),
  JSON.stringify({schema:'evercraft.public-demand.document-cycle-receipt.v1',
   document_key:key,source_url:url,parent_receipt_sha256:parentSha,
   inbox_sha256:sha(inbox),state,...flags}),{mode:0o600});
 return {root,key,inbox,parentKey};
}
test('pending job stays visible without reading public network or producing files',t=>{
 const {root}=setup(t);
 const before=fs.readdirSync(path.join(root,'document-cycle-receipts'));
 const r=auditLegacyPublicDemand({root});
 assert.equal(r.status,'HOLD_PENDING_RESEARCH_JOBS');
 assert.equal(r.planned_jobs,1);
 assert.equal(r.pending_jobs,1);
 assert.equal(r.recorded_receipts,0);
 assert.equal(r.private_files_modified,false);
 assert.equal(r.network_performed,false);
 assert.equal(r.private_content_disclosed,false);
 assert.deepEqual(fs.readdirSync(path.join(root,'document-cycle-receipts')),before);
 assert.doesNotMatch(JSON.stringify(r),/https:|approved\.pdf|legacy-demand-audit-/);
});
test('valid document review receipt is not equated with sale or release authority',t=>{
 const {root}=setup(t,{withReceipt:true});
 const r=auditLegacyPublicDemand({root});
 assert.equal(r.planned_jobs,1);
 assert.equal(r.pending_jobs,0);
 assert.equal(r.recorded_receipts,1);
 assert.equal(r.human_review_receipts,1);
 assert.equal(r.real_revenue_verified,false);
 assert.equal(r.legacy_service_retirement_authorized,false);
 assert.equal(r.status,'HOLD_OWNER_MIGRATION_DECISION');
});
test('date-conflict hold receipt cannot be mistaken for completed business',t=>{
 const {root}=setup(t,{withReceipt:true,state:'hold_document_date_conflict'});
 const r=auditLegacyPublicDemand({root});
 assert.equal(r.held_receipts,1);
 assert.equal(r.status,'HOLD_UNRESOLVED_DOCUMENT_HOLDS');
});
test('tampered receipt binding remains held',t=>{
 const {root,key}=setup(t,{withReceipt:true});
 const receipt=path.join(root,'document-cycle-receipts',key+'.json');
 const data=JSON.parse(fs.readFileSync(receipt));
 data.inbox_sha256='0'.repeat(64);
 fs.writeFileSync(receipt,JSON.stringify(data),{mode:0o600});
 const r=auditLegacyPublicDemand({root});
 assert.equal(r.invalid_receipt_bindings,1);
 assert.equal(r.recorded_receipts,0);
 assert.equal(r.status,'HOLD_INVALID_RECEIPT_PROVENANCE');
});
test('symlinked capture is rejected without reading target',t=>{
 const {root,parentKey}=setup(t);
 const f=path.join(root,'captures',parentKey+'.json');
 fs.rmSync(f);fs.symlinkSync('/etc/hosts',f);
 assert.throws(()=>auditLegacyPublicDemand({root}),/HOLD_PRIVATE_FILE_UNAVAILABLE/);
});
test('incorrect capture SHA is rejected',t=>{
 const {root}=setup(t);
 const f=path.join(root,'document-inbox.json');
 const data=JSON.parse(fs.readFileSync(f));
 data.captures[0].sha256='b'.repeat(64);
 fs.writeFileSync(f,JSON.stringify(data),{mode:0o600});
 assert.throws(()=>auditLegacyPublicDemand({root}),/HOLD_CAPTURE_HASH_MISMATCH/);
});
test('noncanonical inbox path and relative roots fail closed',t=>{
 const {root}=setup(t);
 assert.throws(()=>auditLegacyPublicDemand({root:'./relative'}),/HOLD_EXPLICIT_ABSOLUTE_PATH_REQUIRED/);
 assert.throws(()=>auditLegacyPublicDemand({root,inbox:path.join(root,'other.json')}),
   /HOLD_NONCANONICAL_INBOX_PATH/);
});
test('untrusted origins are rejected before any fetch',t=>{
 const {root,parentKey}=setup(t);
 const f=path.join(root,'captures',parentKey+'.json');
 const d=JSON.parse(fs.readFileSync(f));
 d.capture.document_pointers[0].url='https://example.com/unknown.pdf';
 const updated=Buffer.from(JSON.stringify(d));fs.writeFileSync(f,updated,{mode:0o600});
 const inboxPath=path.join(root,'document-inbox.json');
 const inbox=JSON.parse(fs.readFileSync(inboxPath));
 inbox.captures[0].sha256=sha(updated);
 fs.writeFileSync(inboxPath,JSON.stringify(inbox),{mode:0o600});
 assert.throws(()=>auditLegacyPublicDemand({root}),/HOLD_INVALID_SOURCE_URL/);
});
test('private refresh receipts are counted without listing names or contents',t=>{
 const {root}=setup(t);
 fs.writeFileSync(path.join(root,'source-refresh-receipts','slot-23.json'),'{}',{mode:0o600});
 const r=auditLegacyPublicDemand({root});
 assert.equal(r.source_refresh_receipt_count,1);
 assert.equal(r.source_refresh_authority_verified,false);
 assert.doesNotMatch(JSON.stringify(r),/slot-23/);
});

test('owner runtime adapter extracts only two explicit private bindings',()=>{
 const root='/home/coach/private-research';
 const inbox=root+'/document-inbox.json';
 const data=Buffer.from('TOKEN=never-output-secret\0SYSTEMIA_PUBLIC_DEMAND_RESEARCH_ROOT='+root+
  '\0SYSTEMIA_PUBLIC_DEMAND_DOCUMENT_INBOX='+inbox+'\0PASSWORD=other-secret\0');
 const binding=parseRuntimeBindings(data);
 assert.deepEqual(binding,{root,inbox});
 assert.doesNotMatch(JSON.stringify(binding),/never-output-secret|other-secret/);
});
test('owner runtime adapter holds absent, duplicate and noncanonical bindings',()=>{
 assert.throws(()=>parseRuntimeBindings(Buffer.from('TOKEN=secret\0')),
  /HOLD_PRIVATE_OWNER_BINDINGS_UNAVAILABLE/);
 assert.throws(()=>parseRuntimeBindings(Buffer.from(
  'SYSTEMIA_PUBLIC_DEMAND_RESEARCH_ROOT=/a\0'+
  'SYSTEMIA_PUBLIC_DEMAND_RESEARCH_ROOT=/b\0'+
  'SYSTEMIA_PUBLIC_DEMAND_DOCUMENT_INBOX=/a/document-inbox.json\0')),
  /HOLD_DUPLICATE_OWNER_BINDING/);
 assert.throws(()=>parseRuntimeBindings(Buffer.from(
  'SYSTEMIA_PUBLIC_DEMAND_RESEARCH_ROOT=/a\0'+
  'SYSTEMIA_PUBLIC_DEMAND_DOCUMENT_INBOX=/b/document-inbox.json\0')),
  /HOLD_NONCANONICAL_INBOX_PATH/);
});
test('runtime environment parser cannot be fed oversized or nonbuffer input',()=>{
 assert.throws(()=>parseRuntimeBindings(Buffer.alloc(524289)),/HOLD_UNSAFE_OWNER_ENVIRONMENT/);
 assert.throws(()=>parseRuntimeBindings('raw-secret'),/HOLD_UNSAFE_OWNER_ENVIRONMENT/);
});
