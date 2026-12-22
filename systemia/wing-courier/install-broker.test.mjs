import assert from 'node:assert/strict';
import test from 'node:test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {startWingCourierBroker} from './broker.mjs';
import {
 BROKER_PREFLIGHT_SCHEMA,BROKER_LOCAL_PROBE_SCHEMA,
 evaluateWingBrokerConfig,evaluateResearchEnrollmentDelta,renderWingBrokerUnit,installWingBroker,observeLocalWingBroker,
} from './install-broker.mjs';

function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wing-broker-bootstrap-'));
  fs.chmodSync(dir,0o700);
  t.after(()=>fs.rmSync(dir,{force:true,recursive:true}));
  const keyDir=path.join(dir,'keys'),stateDir=path.join(dir,'state');
  fs.mkdirSync(keyDir,{mode:0o700});fs.mkdirSync(stateDir,{mode:0o700});
  const secret=(name,value)=>{
    const file=path.join(keyDir,name);
    fs.writeFileSync(file,value,{mode:0o600});
    return file;
  };
  const wings=['harbor','fallen'].map(wing=>{
    const {publicKey}=crypto.generateKeyPairSync('ed25519');
    const ackVerifyPublicKeyFile=path.join(keyDir,wing+'.ack.pub');
    fs.writeFileSync(ackVerifyPublicKeyFile,
      publicKey.export({format:'pem',type:'spki'}),{mode:0o644});
    const sendTokenFile=secret(wing+'.send',crypto.randomBytes(48).toString('base64url'));
    const receiveTokenFile=secret(wing+'.receive',crypto.randomBytes(48).toString('base64url'));
    return {wing,allowedDestinations:[wing==='harbor'?'fallen':'harbor'],
      ackVerifyPublicKeyFile,sendTokenFile,receiveTokenFile};
  });
  const configPath=path.join(dir,'broker.json');
  const cfg={stateDir,port:8851,wings};
  const write=()=>fs.writeFileSync(configPath,JSON.stringify(cfg),{mode:0o600});
  write();
  return {dir,keyDir,stateDir,configPath,cfg,wings,write};
}
test('owner-local broker dry-run verifies two scoped wing keys, no secrets or service writes',async t=>{
  const f=fixture(t);
  const plan=evaluateWingBrokerConfig({configPath:f.configPath});
  assert.equal(plan.schema,BROKER_PREFLIGHT_SCHEMA);
  assert.equal(plan.readyForOwnedLocalActivation,true);
  assert.equal(plan.mode,'DRY_RUN');
  assert.equal(plan.port,8851);
  assert.equal(plan.scope,'harbor<->fallen only');
  assert.equal(plan.separateTokens,4);
  assert.equal(plan.privateStorageChecked,true);
  assert.equal(plan.publicRouteActivatedByThisTool,false);
  assert.equal(plan.customerAssetsTransferred,false);
  assert.doesNotMatch(JSON.stringify(plan),new RegExp(
    fs.readFileSync(f.wings[0].sendTokenFile,'utf8')));
  const home=path.join(f.dir,'home');
  fs.mkdirSync(home,{mode:0o700});
  const dry=await installWingBroker({configPath:f.configPath,home});
  assert.equal(dry.unitInstalled,false);
  assert.equal(fs.existsSync(path.join(home,'.config')),false);
});
test('systemd unit is loopback broker only, no root shell or Fabric activation',()=>{
  const unit=renderWingBrokerUnit({
    nodeBin:'/usr/bin/node',sourceRoot:'/home/operator/forge-operator',
    configPath:'/home/operator/private/wing-broker.json',
  });
  assert.match(unit,/systemia\/wing-courier\/broker\.mjs/);
  assert.match(unit,/NoNewPrivileges=true/);
  assert.match(unit,/UMask=0077/);
  assert.doesNotMatch(unit,/EVERCRAFT_WING_COURIER_ROUTE_ENABLED|sudo|bash -c|ExecStart=\/bin\/sh/);
  assert.throws(()=>renderWingBrokerUnit({
    nodeBin:'/usr/bin/node',sourceRoot:'/tmp/x;bad',
    configPath:'/tmp/private.json',
  }),/unsafe_service_argument/);
});
test('cannot activate without separately confirming actual owned machine',async t=>{
  const f=fixture(t);
  const home=path.join(f.dir,'home');fs.mkdirSync(home,{mode:0o700});
  await assert.rejects(()=>installWingBroker({
    configPath:f.configPath,home,activate:true,confirmOwnedHost:false,
  }),/confirm_owned_host_required/);
  assert.equal(fs.existsSync(path.join(home,'.config')),false);
});
test('wrong port, wing route and reused tokens fail closed',t=>{
  const f=fixture(t);
  f.cfg.port=8792;f.write();
  assert.throws(()=>evaluateWingBrokerConfig({configPath:f.configPath}),/config_or_port_invalid/);
  f.cfg.port=8791;f.write();
  assert.throws(()=>evaluateWingBrokerConfig({configPath:f.configPath}),/config_or_port_invalid/);
  f.cfg.port=8851;f.cfg.wings[0].allowedDestinations=['fallen','outside'];f.write();
  assert.throws(()=>evaluateWingBrokerConfig({configPath:f.configPath}),/wing_scope_invalid/);
  f.cfg.wings[0].allowedDestinations=['fallen'];f.write();
  fs.writeFileSync(f.wings[1].sendTokenFile,fs.readFileSync(f.wings[0].sendTokenFile));
  assert.throws(()=>evaluateWingBrokerConfig({configPath:f.configPath}),/reused_bearer_token/);
});
test('private config, token and public-key identity checks reject bad setup',t=>{
  const f=fixture(t);
  fs.chmodSync(f.configPath,0o644);
  assert.throws(()=>evaluateWingBrokerConfig({configPath:f.configPath}),/untrusted_file/);
  fs.chmodSync(f.configPath,0o600);
  fs.chmodSync(f.wings[0].receiveTokenFile,0o644);
  assert.throws(()=>evaluateWingBrokerConfig({configPath:f.configPath}),/untrusted_file/);
  fs.chmodSync(f.wings[0].receiveTokenFile,0o600);
  f.wings[1].ackVerifyPublicKeyFile=f.wings[0].ackVerifyPublicKeyFile;
  f.write();
  assert.throws(()=>evaluateWingBrokerConfig({configPath:f.configPath}),/reused_ack_identity/);
  const {privateKey}=crypto.generateKeyPairSync('ed25519');
  const privatePem=privateKey.export({format:'pem',type:'pkcs8'});
  const leaked=path.join(f.keyDir,'unintended-private-ack.key');
  fs.writeFileSync(leaked,privatePem,{mode:0o600});
  f.cfg.wings[1].ackVerifyPublicKeyFile=leaked;
  f.write();
  assert.throws(()=>evaluateWingBrokerConfig({configPath:f.configPath}),/private_key_at_broker_forbidden/);
  const symlink=path.join(f.dir,'alias.json');
  fs.symlinkSync(f.configPath,symlink);
  assert.throws(()=>evaluateWingBrokerConfig({configPath:symlink}),/untrusted_file/);
});
test('owned broker over real loopback denies uncredentialed send and receive',async t=>{
  const f=fixture(t);
  const credentials=f.wings.map(w=>({
    wing:w.wing,allowedDestinations:w.allowedDestinations,
    ackVerifyPublicKeyFile:w.ackVerifyPublicKeyFile,
    sendToken:fs.readFileSync(w.sendTokenFile,'utf8'),
    receiveToken:fs.readFileSync(w.receiveTokenFile,'utf8'),
  }));
  const broker=await startWingCourierBroker({stateDir:f.stateDir,
    wingCredentials:credentials,port:0});
  // Drain the owned listener before fixture(t)'s teardown removes its
  // private directory. Losing a live writer lock must remain an error.
  try{
    const url=new URL(broker.url);
    const result=await observeLocalWingBroker({port:Number(url.port)});
    assert.equal(result.schema,BROKER_LOCAL_PROBE_SCHEMA);
    assert.equal(result.loopbackObserved,true);
    assert.equal(result.unauthenticatedSendDenied,true);
    assert.equal(result.unauthenticatedReceiveDenied,true);
    assert.equal(result.externalTlsObserved,false);
    assert.equal(result.publicRouteActivatedByThisTool,false);
    assert.deepEqual(fs.readdirSync(path.join(f.stateDir,'packages')),[]);
    assert.equal(fs.lstatSync(path.join(f.stateDir,'.wing-courier-writer-active')).isDirectory(),true);
  }finally{
    await broker.close();
  }
  assert.equal(fs.existsSync(path.join(f.stateDir,'.wing-courier-writer-active')),false);
});
test('an impostor local HTTP service cannot pass the auth-denial canary',async t=>{
  const server=http.createServer((req,res)=>{
    res.writeHead(200,{'content-type':'application/json'});
    res.end(JSON.stringify(req.url==='/health'?{
      schema:'evercraft.wing-broker.health.v1',ok:true,plaintextPresent:false,
      productionAuthority:false,externalDeliveryAuthority:false,
    }:{error:'not_authorized'}));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const port=server.address().port;
  await assert.rejects(()=>observeLocalWingBroker({port}),
    /unauthenticated_send_not_denied/);
});

test('research enrollment delta verifies four distinct identities without changing commercial config or enabling broker',t=>{
  const f=fixture(t), candidate=path.join(f.dir,'candidate.json');
  const pins={};
  const research=['systemia-research','nextgen-research'].map((wing,i)=>{
    const {publicKey}=crypto.generateKeyPairSync('ed25519');
    const ackVerifyPublicKeyFile=path.join(f.keyDir,wing+'.pub');
    fs.writeFileSync(ackVerifyPublicKeyFile,publicKey.export({format:'pem',type:'spki'}),{mode:0o600});
    pins[wing]=crypto.createHash('sha256').update(publicKey.export({format:'der',type:'spki'})).digest('hex');
    const token=role=>{const p=path.join(f.keyDir,wing+'.'+role);fs.writeFileSync(p,crypto.randomBytes(48).toString('base64url'),{mode:0o600});return p};
    return {wing,allowedDestinations:[i?'systemia-research':'nextgen-research'],ackVerifyPublicKeyFile,sendTokenFile:token('send'),receiveTokenFile:token('receive')};
  });
  const before=fs.readFileSync(f.configPath,'utf8');
  const cfg=JSON.parse(before);cfg.wings.push(...research);
  const write=()=>fs.writeFileSync(candidate,JSON.stringify(cfg),{mode:0o600});write();
  const args={currentConfigPath:f.configPath,candidateConfigPath:candidate,
    expectedSystemiaFingerprint:pins['systemia-research'],expectedNextgenFingerprint:pins['nextgen-research']};
  const report=evaluateResearchEnrollmentDelta(args);
  assert.equal(report.commercialRowsPreserved,true);
  assert.equal(report.separateTokens,8);
  assert.equal(report.liveEnrollmentVerified,false);
  const executable=fileURLToPath(new URL('./install-broker.mjs',import.meta.url));
  const cliArgs=[executable,'--review-research-delta','--current-config',args.currentConfigPath,
    '--candidate-config',args.candidateConfigPath,'--systemia-fingerprint',args.expectedSystemiaFingerprint,
    '--nextgen-fingerprint',args.expectedNextgenFingerprint];
  const ok=spawnSync(process.execPath,cliArgs,{encoding:'utf8',timeout:5000});
  assert.equal(ok.status,0);assert.deepEqual(JSON.parse(ok.stdout),report);
  assert.ok(!ok.stdout.includes(f.dir));
  const bad=spawnSync(process.execPath,[...cliArgs,'--activate'],{encoding:'utf8',timeout:5000});
  assert.equal(bad.status,2);assert.equal(bad.stdout,'');
  assert.equal(bad.stderr.trim(),'HOLD: research_enrollment_delta_preflight_failed');
  assert.throws(()=>evaluateWingBrokerConfig({configPath:candidate}),/exact_two_wings_required/);
  assert.throws(()=>evaluateResearchEnrollmentDelta({...args,expectedSystemiaFingerprint:'0'.repeat(64)}),/research_signer_pin_mismatch/);
  research[0].allowedDestinations=['fallen'];write();
  assert.throws(()=>evaluateResearchEnrollmentDelta(args),/wing_scope_invalid/);
  research[0].allowedDestinations=['nextgen-research'];
  const saved=research[0].sendTokenFile;research[0].sendTokenFile=cfg.wings[0].sendTokenFile;write();
  assert.throws(()=>evaluateResearchEnrollmentDelta(args),/reused_bearer_token/);
  research[0].sendTokenFile=saved;
  const old=cfg.wings[0].sendTokenFile;cfg.wings[0].sendTokenFile=cfg.wings[0].receiveTokenFile;cfg.wings[0].receiveTokenFile=old;write();
  assert.throws(()=>evaluateResearchEnrollmentDelta(args),/commercial_scope_changed/);
  assert.equal(fs.readFileSync(f.configPath,'utf8'),before);
});

// Exercise the actual CLI lifecycle used by the installed service. Only
// disposable child processes and private synthetic fixture bytes are used.
test('broker CLI drains SIGTERM and SIGINT, but forced termination preserves recovery HOLD',{timeout:20000},async t=>{
  const f=fixture(t);f.cfg.port=0;f.write();
  const executable=fileURLToPath(new URL('./broker.mjs',import.meta.url));
  const lock=path.join(f.stateDir,'.wing-courier-writer-active');
  const start=()=>{
    const child=spawn(process.execPath,[executable,f.configPath],{stdio:['ignore','pipe','pipe']});
    let stdout='',stderr='';
    child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
    child.stdout.on('data',s=>{stdout+=s});
    child.stderr.on('data',s=>{stderr+=s});
    const done=new Promise(resolve=>{
      child.once('error',error=>resolve({error}));
      child.once('close',(code,signal)=>resolve({code,signal}));
    });
    const waitReady=async()=>{
      for(let i=0;i<200;i++){
        const line=stdout.split('\n').find(s=>s.startsWith('{"ready":true,'));
        if(line)return JSON.parse(line);
        if(child.exitCode!==null||child.signalCode!==null)throw Error('synthetic broker exited before ready');
        await new Promise(resolve=>setTimeout(resolve,20));
      }
      throw Error('synthetic broker ready timeout');
    };
    return {child,done,waitReady,stdout:()=>stdout,stderr:()=>stderr};
  };
  const boundedDone=async fixture=>{
    let timeout;
    try{return await Promise.race([fixture.done,new Promise((_,reject)=>{
      timeout=setTimeout(()=>reject(Error('synthetic broker shutdown timeout')),5000);
    })])}finally{clearTimeout(timeout)}
  };
  let instance;
  try{
    for(const signal of ['SIGTERM','SIGINT']){
      instance=start();
      const ready=await instance.waitReady();
      assert.equal(ready.encryptedOnly,true);
      assert.equal(fs.lstatSync(lock).isDirectory(),true);
      const health=await fetch(ready.loopback+'/health',{signal:AbortSignal.timeout(3000)});
      assert.equal(health.status,200);
      await health.json();
      assert.equal(instance.child.kill(signal),true);
      assert.deepEqual(await boundedDone(instance),{code:0,signal:null});
      assert.match(instance.stdout(),/"stopped":true,"writerReleased":true/);
      assert.equal(fs.existsSync(lock),false);
      instance=null;
    }
    instance=start();await instance.waitReady();
    const owned=fs.lstatSync(lock);
    assert.equal(instance.child.kill('SIGKILL'),true);
    assert.deepEqual(await boundedDone(instance),{code:null,signal:'SIGKILL'});
    instance=null;
    assert.equal(fs.lstatSync(lock).ino,owned.ino);
    instance=start();
    assert.deepEqual(await boundedDone(instance),{code:1,signal:null});
    assert.match(instance.stderr(),/queue_writer_active_or_recovery_required/);
    assert.equal(fs.lstatSync(lock).ino,owned.ino);
    instance=null;
    // Explicit cleanup of the synthetic fixture only, after all children exit.
    fs.rmdirSync(lock);
    console.log(JSON.stringify({schema:'evercraft.wing-courier.cli-shutdown-observation.v1',
      synthetic_only:true,sigterm_drained:true,sigint_drained:true,
      forced_exit_preserved_lock:true,automatic_restart_held:true,live_service_modified:false}));
  }finally{
    if(instance){
      if(instance.child.exitCode===null&&instance.child.signalCode===null)instance.child.kill('SIGKILL');
      await boundedDone(instance);
    }
  }
});
