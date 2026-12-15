// Full disposable Local Organism proof, separate from ordinary regression tests.
// Run in an isolated network namespace with loopback only and clean HOME/TMPDIR.
// This exercises real existing Core/Kaidance workers, not synthetic replacements.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {startLocalOrganism} from './local-organism.mjs';
import {inspectVisualCustody} from '../mcp/fabric-visual-custody-inventory.mjs';
import {visualCustodyFingerprint} from '../mcp/fabric-visual-recovery.mjs';
import {materializeVisualBundle} from '../mcp/fabric-visual-materialization.mjs';
import {visualWitnessSigningBytes} from '../mcp/fabric-visual-witness-transition.mjs';
const origin='https://fixture.invalid/visuals',storeId='fixture-full-organism';
const campaign=JSON.parse(fs.readFileSync(new URL('../graphics-command/campaigns/website-audit-attention.json',import.meta.url),'utf8'));
const interfaces=Object.keys(os.networkInterfaces());
if(interfaces.length!==1||interfaces[0]!=='lo'||!os.networkInterfaces().lo.some(x=>x.address==='127.0.0.1'))throw Error('isolated_loopback_network_required');
const releaseRef=process.argv[2];
if(!/^[a-f0-9]{40}$/.test(releaseRef||''))throw Error('exact_release_pin_required');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'visual-full-organism-'));
let organism,reservation;
try{
 const auth=path.join(root,'authority');fs.mkdirSync(auth);fs.chmodSync(auth,0o755);
 const lockPath=path.join(auth,'visual.lock');fs.writeFileSync(lockPath,'');fs.chmodSync(lockPath,0o644);
 const lockOptions={lockPath,ownerUid:process.getuid()};
 const stateDir=path.join(root,'visual');fs.mkdirSync(stateDir,{mode:0o700});
 fs.writeFileSync(path.join(stateDir,'index.html'),'historical landing');fs.writeFileSync(path.join(stateDir,'index.json'),'{"count":0}');
 const inventory=()=>inspectVisualCustody({stateDir,origin});
 const seeded=materializeVisualBundle({stateDir,origin,lockOptions,kind:'campaign',input:{...campaign,id:'historical-fixture',slug:'historical-fixture'},expectedFingerprint:visualCustodyFingerprint(inventory(),origin)});
 assert.equal(seeded.status,'materialized');
 const before=inventory(),prior={storeId,origin,sequence:8,fingerprint:seeded.candidateFingerprint};
 const trustDir=path.join(root,'trusted');fs.mkdirSync(trustDir,{mode:0o700});
 const checkpointPath=path.join(trustDir,'checkpoint.json');fs.writeFileSync(checkpointPath,JSON.stringify(prior),{mode:0o600});
 const keys=crypto.generateKeyPairSync('ed25519');
 const trust={storeId,prior,checkpointPath,publicKeyPem:keys.publicKey.export({type:'spki',format:'pem'})};
 reservation=net.createServer();
 await new Promise((resolve,reject)=>{reservation.once('error',reject);reservation.listen(0,'127.0.0.1',resolve);});
 const port=reservation.address().port;
 await new Promise((resolve,reject)=>reservation.close(e=>e?reject(e):resolve()));
 organism=await startLocalOrganism({root:path.join(root,'organism'),nodeId:'fixture-visual-organism',releaseRef,
  nativeBrowserBootstrap:false,remoteBrokerUrl:'',remoteOperatorEnabled:false,companyHeartbeatEnabled:false,
  fabricCommercialIntakeMode:'standby',fabricFaieWriterMode:'standby',fabricVisualWriterMode:'trusted_write',
  fabricLoopbackPort:port,fabricVisualStateDir:stateDir,fabricVisualOrigin:origin,fabricVisualWriteTrust:trust,
  fabricVisualWriterLockOptions:lockOptions});
 assert.equal(organism.receipt.fabric.visual_write_startup_admitted,true);
 assert.equal(organism.receipt.public_ingress,false);
 const health=await organism.health();assert.equal(health.ok,true,JSON.stringify(health));
 const capability=organism.getVisualWriteCapability();assert.ok(capability);
 const external=()=>spawnSync('/usr/bin/flock',['--exclusive','--nonblock','--conflict-exit-code','75',lockPath,'true']).status;
 assert.equal(external(),75);
 const blocked=await fetch('http://127.0.0.1:'+port+'/api/visuals/ingest',{method:'POST',headers:{'content-type':'application/json'},body:'{}',signal:AbortSignal.timeout(5000)});
 assert.equal(blocked.status,503);
 const m=capability.materialize({kind:'campaign',input:campaign});assert.equal(m.status,'awaiting_signed_approval',JSON.stringify(m));
 const body={schema:'evercraft.visual-witness-transition.v1',storeId,origin,sequence:9,previousFingerprint:prior.fingerprint,nextFingerprint:m.materialization.candidateFingerprint};
 const approval={body,signature:crypto.sign(null,visualWitnessSigningBytes(body),keys.privateKey).toString('base64')};
 const committed=capability.commit(approval);assert.equal(committed.status,'committed');
 assert.equal(external(),75);
 assert.deepEqual(JSON.parse(fs.readFileSync(checkpointPath,'utf8')),committed.checkpoint.nextCheckpoint);
 assert.deepEqual(inventory().files.filter(x=>!x.path.startsWith(campaign.slug+'/')),before.files);
 const serialized=JSON.stringify(organism.receipt);
 for(const value of [prior.fingerprint,body.nextFingerprint,checkpointPath,trust.publicKeyPem,approval.signature])assert.ok(!serialized.includes(value));
 await organism.close();organism=null;
 assert.equal(capability.materialize({kind:'campaign',input:campaign}).status,'managed_write_not_admitted');
 assert.equal(external(),0);
 console.log(JSON.stringify({schema:'evercraft.visual-full-organism-proof.v1',ok:true,release_ref:releaseRef,
  actual_organism_started:true,kaidance_core_fabric_health_passed:true,visual_write_startup_admitted:true,
  signed_checkpoint_committed:true,prior_bytes_preserved:true,capability_revoked:true,public_ingress:false,
  production_mutations:0},null,2));
}finally{
 try{if(reservation?.listening)await new Promise(resolve=>reservation.close(()=>resolve()));await organism?.close();}
 finally{fs.rmSync(root,{recursive:true,force:true});}
}
