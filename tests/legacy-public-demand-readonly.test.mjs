import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {auditLegacyPublicDemand,deriveAdmittedOwnerWorkspace,verifyOwnerServiceIdentity,readPinnedSourceRegistry} from '../systemia/organism/legacy-public-demand-readonly.mjs';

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
test('changed current inbox leaves historical receipt lineage unverified, not declared corrupt',t=>{
 const {root}=setup(t,{withReceipt:true,state:'hold_document_cycle'});
 const inboxPath=path.join(root,'document-inbox.json');
 // Previous manifest bytes are no longer current, just as the historical
 // resident kept prior per-job receipts while its inbox changed.
 fs.appendFileSync(inboxPath,'\n');
 const r=auditLegacyPublicDemand({root});
 assert.equal(r.planned_jobs,1);
 assert.equal(r.pending_jobs,0);
 assert.equal(r.receipt_files_present,1);
 assert.equal(r.recorded_receipts,0);
 assert.equal(r.invalid_receipt_bindings,0);
 assert.equal(r.historical_inbox_lineage_unverified_receipts,1);
 assert.equal(r.historical_manifest_fingerprints_observed,1);
 assert.equal(r.historical_held_receipts_unverified,1);
 assert.equal(r.status,'HOLD_HISTORICAL_INBOX_LINEAGE_UNVERIFIED');
 assert.equal(r.legacy_service_retirement_authorized,false);
});
test('tampered stable receipt identity remains held independently of manifest changes',t=>{
 const {root,key}=setup(t,{withReceipt:true});
 const receipt=path.join(root,'document-cycle-receipts',key+'.json');
 const data=JSON.parse(fs.readFileSync(receipt));
 data.parent_receipt_sha256='0'.repeat(64);
 fs.writeFileSync(receipt,JSON.stringify(data),{mode:0o600});
 const r=auditLegacyPublicDemand({root});
 assert.equal(r.invalid_receipt_bindings,1);
 assert.equal(r.historical_inbox_lineage_unverified_receipts,0);
 assert.equal(r.recorded_receipts,0);
 assert.equal(r.status,'HOLD_INVALID_RECEIPT_PROVENANCE');
});
test('malformed recorded inbox fingerprint is invalid, not certified historical provenance',t=>{
 const {root,key}=setup(t,{withReceipt:true});
 const receipt=path.join(root,'document-cycle-receipts',key+'.json');
 const data=JSON.parse(fs.readFileSync(receipt));
 data.inbox_sha256='unverified';
 fs.writeFileSync(receipt,JSON.stringify(data),{mode:0o600});
 const r=auditLegacyPublicDemand({root});
 assert.equal(r.invalid_receipt_bindings,1);
 assert.equal(r.historical_inbox_lineage_unverified_receipts,0);
 assert.equal(r.status,'HOLD_INVALID_RECEIPT_PROVENANCE');
});
test('historical review receipt is not authority, even if stable identity matches',t=>{
 const {root}=setup(t,{withReceipt:true,state:'commercial_review_required'});
 fs.appendFileSync(path.join(root,'document-inbox.json'),'\n');
 const r=auditLegacyPublicDemand({root});
 assert.equal(r.historical_human_review_receipts_unverified,1);
 assert.equal(r.human_review_receipts,0);
 assert.equal(r.real_revenue_verified,false);
 assert.equal(r.outreach_authorized,false);
 assert.equal(r.status,'HOLD_HISTORICAL_INBOX_LINEAGE_UNVERIFIED');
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


function admittedFixture(){
 const service={service_key:'kaidance-public-demand-documents',
  mode:'cycle',cadence_seconds:300,
  executable:'systemia/revenue-desk/public-demand-document-cycle.mjs',
  env_args:{'--root':'SYSTEMIA_PUBLIC_DEMAND_RESEARCH_ROOT',
    '--inbox':'SYSTEMIA_PUBLIC_DEMAND_DOCUMENT_INBOX'}};
 const registry={schema:'evercraft.systemia.resident-supervisor-config.v1',
  services:[service]};
 const health={schema:'evercraft.systemia.resident-supervisor-health.v1',
  running:true,services:[{service_key:service.service_key,status:'idle',
    run_count:371,last_exit_code:0}]};
 const stateRoot='/home/coach/.local/state/evercraft/organism';
 return {stateRoot,registry,health};
}
test('owner nested Core workspace derives only pinned legacy private path',()=>{
 const fixture=admittedFixture();
 const b=deriveAdmittedOwnerWorkspace(fixture);
 assert.equal(b.root,fixture.stateRoot+'/compute/services/systemia-core/workspace/public-demand-research');
 assert.equal(b.inbox,b.root+'/document-inbox.json');
 assert.equal(Object.keys(b).length,2);
 assert.doesNotMatch(JSON.stringify(b),/TOKEN|PASSWORD|DOCUMENT_TEXT/);
});
test('parent environment absence is not fatal when nested supervisor is authoritative',()=>{
 const f=admittedFixture();
 // Actual installed Compute code passes paths via its in-process serviceEnv,
 // not via /proc/$pid/environ of the user organism.
 assert.equal(deriveAdmittedOwnerWorkspace(f).inbox.endsWith('/document-inbox.json'),true);
});
test('missing or stopped supervisor holds regardless of root existence',()=>{
 const f=admittedFixture();
 f.health.running=false;
 assert.throws(()=>deriveAdmittedOwnerWorkspace(f),/HOLD_OWNER_SUPERVISOR_NOT_VERIFIED/);
 f.health.running=true;f.health.schema='unverified';
 assert.throws(()=>deriveAdmittedOwnerWorkspace(f),/HOLD_OWNER_SUPERVISOR_NOT_VERIFIED/);
});
test('removed, changed, and duplicate legacy registration cannot grant read access',()=>{
 const f=admittedFixture();
 f.registry.services[0].executable='another/module.mjs';
 assert.throws(()=>deriveAdmittedOwnerWorkspace(f),/HOLD_OWNER_LEGACY_REGISTRATION_NOT_VERIFIED/);
 f.registry.services[0].executable='systemia/revenue-desk/public-demand-document-cycle.mjs';
 f.registry.services.push({...f.registry.services[0]});
 assert.throws(()=>deriveAdmittedOwnerWorkspace(f),/HOLD_OWNER_LEGACY_REGISTRATION_NOT_VERIFIED/);
});
test('missing historical admitted service row rejects derived path',()=>{
 const f=admittedFixture();
 f.health.services=[];
 assert.throws(()=>deriveAdmittedOwnerWorkspace(f),/HOLD_OWNER_LEGACY_SERVICE_NOT_ADMITTED/);
 f.health.services=[{service_key:'kaidance-public-demand-documents',status:'disabled'}];
 assert.throws(()=>deriveAdmittedOwnerWorkspace(f),/HOLD_OWNER_LEGACY_SERVICE_NOT_ADMITTED/);
});
test('unrelated service does not substitute for historical document admission',()=>{
 const f=admittedFixture();
 f.health.services=[{service_key:'kaidance-mission-publisher',status:'running'}];
 assert.throws(()=>deriveAdmittedOwnerWorkspace(f),/HOLD_OWNER_LEGACY_SERVICE_NOT_ADMITTED/);
});

const pinnedOwnerRevision='12a70de4a149a33ab67169fa4fec2c3f80f87067';
function ownerProcessFixture(){
 const expectedInstall='/home/coach/.local/share/evercraft/forge-operator';
 return {expectedInstall,processCwd:expectedInstall,
  processArgv:['/usr/bin/node',expectedInstall+'/systemia/compute/local-organism.mjs',
   '--root','/private/owner/instrumentation/never-print'],
  installedSha:pinnedOwnerRevision};
}
test('process cwd, entrypoint and exact installed source authenticate existing owner organism',()=>{
 const sample=ownerProcessFixture();
 assert.equal(verifyOwnerServiceIdentity(sample),true);
});
test('metadata WorkingDirectory and process cwd are non-authoritative if PID entrypoint and release are pinned',()=>{
 const sample=ownerProcessFixture();
 // String-form systemctl metadata is deliberately not an authority gate.
 const simulatedWorkingDirectoryMetadata='- /home/coach/.local/share/evercraft/forge-operator';
 assert.notEqual(simulatedWorkingDirectoryMetadata,sample.processCwd);
 assert.equal(verifyOwnerServiceIdentity(sample),true);
});
test('changing the live process cwd does not change systemd-owned entrypoint identity',()=>{
 const sample=ownerProcessFixture();
 sample.processCwd='/tmp/runtime-private-workspace';
 assert.equal(verifyOwnerServiceIdentity(sample),true);
});
test('another Node entrypoint never inherits organism authority',()=>{
 const sample=ownerProcessFixture();
 sample.processArgv=['/usr/bin/node','/tmp/other/launch.mjs'];
 assert.throws(()=>verifyOwnerServiceIdentity(sample),/HOLD_OWNER_PROCESS_ENTRYPOINT_UNVERIFIED/);
});
test('changing the running installed source pin holds a replacement release',()=>{
 const sample=ownerProcessFixture();
 sample.installedSha='0'.repeat(40);
 assert.throws(()=>verifyOwnerServiceIdentity(sample),/HOLD_OWNER_SOURCE_REVISION_UNVERIFIED/);
});
test('owner process check does not accept malformed entrypoint or untrusted root',()=>{
 const sample=ownerProcessFixture();
 sample.processArgv='NODE_PATH=leak';
 assert.throws(()=>verifyOwnerServiceIdentity(sample),/HOLD_OWNER_PROCESS_ENTRYPOINT_UNVERIFIED/);
 sample.processArgv=[];
 sample.expectedInstall='relative/untrusted/source';
 assert.throws(()=>verifyOwnerServiceIdentity(sample),/HOLD_OWNER_INSTALL_ROOT_UNVERIFIED/);
});
test('a later argv matching the expected source cannot impersonate ExecStart',()=>{
 const sample=ownerProcessFixture();
 sample.processArgv=['/usr/bin/node','/tmp/unsafe-entrypoint.mjs',
  sample.expectedInstall+'/systemia/compute/local-organism.mjs'];
 assert.throws(()=>verifyOwnerServiceIdentity(sample),/HOLD_OWNER_PROCESS_ENTRYPOINT_UNVERIFIED/);
});

test('SHA-verified Git resident registry with ordinary mode 0644 is readable',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'resident-registry-source-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'resident-services.json');
 fs.writeFileSync(file,JSON.stringify({schema:'evercraft.systemia.resident-supervisor-config.v1',
  services:[{service_key:'legacy'}]}),{mode:0o644});
 fs.chmodSync(file,0o644);
 assert.equal(readPinnedSourceRegistry(file).services[0].service_key,'legacy');
});
test('source registry symlinks and wrong schema remain prohibited',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'resident-registry-unsafe-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const target=path.join(dir,'real.json'),link=path.join(dir,'link.json');
 fs.writeFileSync(target,JSON.stringify({schema:'wrong',services:[]}),{mode:0o644});
 assert.throws(()=>readPinnedSourceRegistry(target),/HOLD_SOURCE_REGISTRY_UNREADABLE/);
 fs.symlinkSync(target,link);
 assert.throws(()=>readPinnedSourceRegistry(link),/HOLD_SOURCE_REGISTRY_UNREADABLE/);
});
test('old inbox permits up to 20 distinct document indices in bounded captures',t=>{
 const {root,parentKey}=setup(t);
 const parentFile=path.join(root,'captures',parentKey+'.json');
 const parent=JSON.parse(fs.readFileSync(parentFile));
 parent.capture.document_pointers=Array.from({length:4},(_,i)=>({
  url:'https://www.susta.org/approved'+i+'.pdf',
  status:'unverified_document_pointer'
 }));
 const raw=Buffer.from(JSON.stringify(parent));fs.writeFileSync(parentFile,raw,{mode:0o600});
 const inboxFile=path.join(root,'document-inbox.json');
 const inbox=JSON.parse(fs.readFileSync(inboxFile));
 inbox.captures[0].sha256=sha(raw);
 inbox.captures[0].indices=[0,1,2,3];
 fs.writeFileSync(inboxFile,JSON.stringify(inbox),{mode:0o600});
 const report=auditLegacyPublicDemand({root});
 assert.equal(report.planned_jobs,4);
 assert.equal(report.pending_jobs,4);
});

test('verified install symlink alias may name same installed systemd entrypoint',()=>{
 const sample=ownerProcessFixture();
 sample.verifiedInstallAlias='/home/coach/.local/share/evercraft/forge-operator';
 sample.expectedInstall='/mnt/verified-worktree/forge-operator';
 assert.equal(verifyOwnerServiceIdentity(sample),true);
 sample.processArgv=['/usr/bin/node','/other/unsafe/entry.mjs',
  sample.verifiedInstallAlias+'/systemia/compute/local-organism.mjs'];
 assert.throws(()=>verifyOwnerServiceIdentity(sample),/HOLD_OWNER_PROCESS_ENTRYPOINT_UNVERIFIED/);
});

test('historical document hold stage aggregates without leaking raw reason',t=>{
 const {root,key}=setup(t,{withReceipt:true,state:'hold_document_cycle'});
 const file=path.join(root,'document-cycle-receipts',key+'.json');
 const row=JSON.parse(fs.readFileSync(file));
 row.stage='extraction';row.reason='PRIVATE_DOCUMENT_PATH_AND_SECRET:do-not-show';
 fs.writeFileSync(file,JSON.stringify(row),{mode:0o600});
 fs.appendFileSync(path.join(root,'document-inbox.json'),'\n');
 const r=auditLegacyPublicDemand({root});
 assert.equal(r.historical_held_receipts_unverified,1);
 assert.equal(r.historical_hold_stage_counts_unverified.extraction,1);
 assert.equal(r.current_hold_stage_counts.extraction,0);
 assert.equal(r.status,'HOLD_HISTORICAL_INBOX_LINEAGE_UNVERIFIED');
 assert.doesNotMatch(JSON.stringify(r),/PRIVATE_DOCUMENT_PATH_AND_SECRET|do-not-show/);
});
test('current holds are counted separately from historical holds',t=>{
 const {root,key}=setup(t,{withReceipt:true,state:'hold_document_cycle'});
 const file=path.join(root,'document-cycle-receipts',key+'.json');
 const row=JSON.parse(fs.readFileSync(file));
 row.stage='triage';
 fs.writeFileSync(file,JSON.stringify(row),{mode:0o600});
 const r=auditLegacyPublicDemand({root});
 assert.equal(r.current_hold_stage_counts.triage,1);
 assert.equal(r.historical_hold_stage_counts_unverified.triage,0);
 assert.equal(r.recorded_receipts,1);
});
test('untrusted private hold stage cannot appear in sanitized result',t=>{
 const {root,key}=setup(t,{withReceipt:true,state:'hold_document_cycle'});
 const file=path.join(root,'document-cycle-receipts',key+'.json');
 const row=JSON.parse(fs.readFileSync(file));
 row.stage='/private/DO_NOT_PRINT';
 row.reason='secret-value';
 fs.writeFileSync(file,JSON.stringify(row),{mode:0o600});
 const r=auditLegacyPublicDemand({root});
 assert.equal(r.current_hold_stage_counts.unknown,1);
 assert.doesNotMatch(JSON.stringify(r),/\/private\/DO_NOT_PRINT|secret-value|DO_NOT_PRINT/);
});
