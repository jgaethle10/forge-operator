import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {runResearchCourierTick} from './kaidance-research-custody.mjs';
const wing='nextgen-research',peer='systemia-research';
function fixture(t){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'research-custody-'));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const dir=(p)=>{fs.mkdirSync(p,{recursive:true,mode:0o700});return p};
 const configDir=dir(path.join(home,'.config/evercraft'));
 const destinationDir=dir(path.join(home,'.local/share/evercraft/research-courier/custody'));
 const companyOutDir=dir(path.join(home,'kaidance-company-heartbeat'));
 const privateFile=(name,data)=>{const p=path.join(configDir,name);fs.writeFileSync(p,data,{mode:0o600});return p;};
 const x=crypto.generateKeyPairSync('x25519'),s=crypto.generateKeyPairSync('ed25519'),remote=crypto.generateKeyPairSync('ed25519');
 const cfg={wing,baseUrl:'https://fabric.systemiacommandcenters.com/api/internal/wing-courier',
  receiveTokenFile:privateFile('receive','a'.repeat(64)),receiverPrivateKeyFile:privateFile('decrypt',x.privateKey.export({format:'pem',type:'pkcs8'})),
  receiverSigningKeyFile:privateFile('sign',s.privateKey.export({format:'pem',type:'pkcs8'})),destinationDir,
  senderVerifyPublicKeys:{[peer]:privateFile('peer.pub',remote.publicKey.export({format:'pem',type:'spki'}))}};
 const configPath=privateFile('research-courier.json',JSON.stringify(cfg));
 let calls=0;
 const poll=async()=>{calls++;return {schema:'evercraft.wing-courier.poll.v1',wing,received:1,results:[{state:'RECEIVED_VERIFIED_AND_ACK_REPORTED',id:'private'}],systemiaAdmitted:false,customerDeliveryAuthorized:false};};
 return {args:{home,companyOutDir,tick:10,poll},cfg,configPath,companyOutDir,calls:()=>calls,destinationDir};
}
test('research heartbeat is inert in CI, duplicates and missing owner config',async t=>{
 const f=fixture(t);
 assert.equal((await runResearchCourierTick({...f.args,githubActions:true})).status,'not_admitted');
 assert.equal((await runResearchCourierTick({...f.args,companyDuplicate:true})).status,'not_admitted');
 fs.unlinkSync(f.configPath);
 assert.equal((await runResearchCourierTick(f.args)).status,'not_admitted');assert.equal(f.calls(),0);
});
test('research custody records only sanitized outcome once per company tick',async t=>{
 const f=fixture(t);
 const a=await runResearchCourierTick(f.args);assert.equal(a.status,'custody_ack_reported');assert.equal(a.execution_authorized,false);
 assert.equal((await runResearchCourierTick(f.args)).status,'duplicate_or_clock_rollback');
 assert.equal((await runResearchCourierTick({...f.args,tick:9})).status,'duplicate_or_clock_rollback');
 const record=JSON.parse(fs.readFileSync(path.join(f.companyOutDir,'research-courier-status.json')));
 assert.equal(record.tick,10);assert.equal(record.received,1);assert.equal(JSON.stringify(record).includes('private'),false);
 assert.equal(f.calls(),1);
});
test('interrupted claim cannot dispatch another poll',async t=>{
 const f=fixture(t);fs.writeFileSync(path.join(f.companyOutDir,'research-courier-cycle.lock'),'interrupted',{mode:0o600});
 assert.equal((await runResearchCourierTick(f.args)).status,'held_cycle_state');assert.equal(f.calls(),0);
});
test('concurrent same-tick calls admit at most one poll',async t=>{
 const f=fixture(t);
 const results=await Promise.all([runResearchCourierTick(f.args),runResearchCourierTick(f.args)]);
 assert.equal(results.filter(r=>r.status==='custody_ack_reported').length,1);assert.equal(f.calls(),1);
});
test('research config cannot include admission authority or alternate root',async t=>{
 const f=fixture(t);
 fs.writeFileSync(f.configPath,JSON.stringify({...f.cfg,intakeStateDir:f.companyOutDir}));
 assert.equal((await runResearchCourierTick(f.args)).status,'held_config_or_capacity');
 fs.writeFileSync(f.configPath,JSON.stringify({...f.cfg,destinationDir:f.companyOutDir}));
 assert.equal((await runResearchCourierTick(f.args)).status,'held_config_or_capacity');assert.equal(f.calls(),0);
});
test('transport exception remains a sanitized hold and no in-tick replay',async t=>{
 const f=fixture(t);
 const a=await runResearchCourierTick({...f.args,poll:async()=>{throw Error('secret fixture');}});
 assert.equal(a.status,'held_transport');assert.equal(JSON.stringify(a).includes('secret'),false);
 assert.equal((await runResearchCourierTick(f.args)).status,'duplicate_or_clock_rollback');assert.equal(f.calls(),0);
});
test('custody symlink and over-budget store deny network',async t=>{
 const f=fixture(t);const p=path.join(f.destinationDir,'bad');
 fs.symlinkSync(f.configPath,p);assert.equal((await runResearchCourierTick(f.args)).status,'held_config_or_capacity');
 fs.unlinkSync(p);const fd=fs.openSync(p,'wx',0o600);fs.ftruncateSync(fd,32*1024*1024);fs.closeSync(fd);
 assert.equal((await runResearchCourierTick(f.args)).status,'held_config_or_capacity');assert.equal(f.calls(),0);
});
