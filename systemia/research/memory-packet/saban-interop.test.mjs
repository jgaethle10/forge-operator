import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { AmbientDeviceRegistry } from '../../saban/ambient-device-registry.mjs';
import { normalizeMicroDeviceManifest, microDeviceToAmbientCapabilities } from '../../saban/microseed-device-bridge.mjs';
import { resolveAmbientComputeOffers } from '../../saban/ambient-compute-fabric.mjs';
import { startMicroSeedNativeAgent } from '../../saban/microseed-native-agent.mjs';
import { createMicroSeedNativeAgentAdapter } from '../../saban/microseed-native-agent-adapter.mjs';
import { startMicroSeedGateway } from '../../saban/microseed-gateway.mjs';
import { storeAmbientMemoryObject, readAmbientMemoryObject } from '../../saban/ambient-memory-fabric.mjs';
import { encodeCompact, reconstructCompact } from './compact-index-packet.mjs';
import { encodeKeyring, publicKeyFingerprint, resolveSigningKey } from './trust-keyring.mjs';

async function enrollStorage({root,registry,id,token}){
  const local=normalizeMicroDeviceManifest({
    device_id:id,device_class:'mini-pc',bridge_mode:'native_agent',
    authorization_ref:'owner-'+id,endpoint:'http://127.0.0.1:1',
    supported_workloads:['systemia.blob-store.v1'],
    resources:{cpu_units:1,memory_mb:2048,storage_gb:10},
    placement_labels:['ambient-storage'],persistent_storage:true,max_concurrency:4,
    duty_cycle:'always_on',cpu_utilization_ceiling:0.9,memory_reserve_mb:128,
    attestation:{mode:'device',device_identity:id+'-key'}
  });
  const agent=await startMicroSeedNativeAgent({
    manifest:local,stateDir:path.join(root,id+'-state'),authorizationToken:token,
    telemetryProvider:async()=>({
      primary_function_busy:false,cpu_utilization:0.05,memory_free_mb:1800,
      temperature_c:33,battery_percent:null,external_power:true,
      network_utilization:null,observed_at:new Date().toISOString(),max_age_ms:60000
    })
  });
  const manifest=normalizeMicroDeviceManifest({...local,endpoint:agent.url,observed_at:new Date().toISOString()});
  registry.observe({device_id:id});
  registry.candidate({device_id:id,manifest});
  registry.authorize({
    device_id:id,approval_ref:'approve-'+id,
    expires_at:new Date(Date.now()+3600000).toISOString(),
    heartbeat_target_seconds:300,attestation_mode:'device',attestation_identity:id+'-key'
  });
  registry.heartbeat({device_id:id,capability_manifest_hash:manifest.manifest_hash,attestation_identity:id+'-key'});
  return {agent,manifest};
}

test('compact authenticated packet survives encrypted two-node Saban storage and application verification',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'memory-packet-saban-'));
  const registry=new AmbientDeviceRegistry({root:path.join(root,'registry')});
  const tokens={'storage-a':'token-a','storage-b':'token-b'};
  const nodes=[];let gateway=null;
  try{
    nodes.push(await enrollStorage({root,registry,id:'storage-a',token:tokens['storage-a']}));
    nodes.push(await enrollStorage({root,registry,id:'storage-b',token:tokens['storage-b']}));
    const adapter=createMicroSeedNativeAgentAdapter({
      allowInsecureLan:true,
      credentialResolver:async({device_id})=>tokens[device_id]||''
    });
    gateway=await startMicroSeedGateway({
      registryRoot:path.join(root,'registry'),stateDir:path.join(root,'gateway-state'),
      authorizationToken:'gateway-token',bridgeAdapters:{native_agent:adapter}
    });
    for(const id of Object.keys(tokens)){
      const response=await fetch(gateway.url+'/v1/conformance',{
        method:'POST',
        headers:{authorization:'Bearer gateway-token','content-type':'application/json'},
        body:JSON.stringify({device_id:id})
      });
      assert.equal(response.status,200);
      const body=await response.json();
      assert.deepEqual(body.verified_workloads,['systemia.blob-store.v1']);
    }
    const snapshot=registry.list({now:new Date()});
    const capabilities=snapshot.rows.flatMap(row=>microDeviceToAmbientCapabilities(row.manifest,{conformance:row.conformance}));
    const offers=resolveAmbientComputeOffers({
      capabilities,workloadClass:'systemia.blob-store.v1',
      requireZeroCost:true,requireVerifiedWorkload:true,now:new Date()
    }).offers;
    assert.equal(offers.length,2);
    const records=Array.from({length:40},(_,i)=>({
      id:'saban-packet-'+i,
      payload:'Root mission: '+i.toString(16).padStart(24,'0')+' '+('synthetic-memory-segment-'+i+' ').repeat(180)
    }));
    const rootKeys=generateKeyPairSync('ed25519');
    const signingKeys=generateKeyPairSync('ed25519');
    const keyring=encodeKeyring({
      revision:1,
      keys:[{keyId:'saban-test-signer',publicKey:signingKeys.publicKey,
        notBefore:new Date(Date.now()-60_000).toISOString(),
        notAfter:new Date(Date.now()+3_600_000).toISOString()}],
      revokedKeyIds:[]
    },rootKeys.privateKey);
    const keyringPin=createHash('sha256').update(keyring).digest('hex');
    const trustedSigner=resolveSigningKey(keyring,rootKeys.publicKey,{
      expectedRootFingerprint:publicKeyFingerprint(rootKeys.publicKey),
      expectedBundlePin:keyringPin,expectedRevision:1,keyId:'saban-test-signer'
    });
    const packet=encodeCompact(records,signingKeys.privateKey);
    const raw=Buffer.from(JSON.stringify(packet));
    const stored=await storeAmbientMemoryObject({
      bytes:raw,offers,gatewayUrl:gateway.url,gatewayToken:'gateway-token',
      stateDir:root,replication:2,chunkBytes:8*1024,now:new Date()
    });
    assert.equal(stored.replication,2);
    assert.ok(stored.chunk_count>1);
    assert.equal(stored.encryption.algorithm,'AES-256-GCM');
    assert.equal(stored.encryption.plaintext_persisted_on_storage_nodes,false);
    assert.ok(stored.chunks.every(c=>c.replicas.length===2));
    assert.ok(stored.chunks.every(c=>new Set(c.replicas.map(r=>r.device_id)).size===2));
    assert.equal(stored.external_cash_spend_usd,0);
    assert.equal(stored.commercial_capacity_authorized,false);
    const recovered=await readAmbientMemoryObject({
      object_sha256:stored.object_sha256,gatewayUrl:gateway.url,
      gatewayToken:'gateway-token',stateDir:root
    });
    assert.equal(recovered.object_integrity_verified,true);
    assert.equal(recovered.plaintext_on_storage_nodes,false);
    assert.deepEqual(recovered.bytes,raw);
    assert.deepEqual(reconstructCompact(recovered.bytes,trustedSigner.publicKey,packet.manifestPin),records);
    const again=await storeAmbientMemoryObject({
      bytes:raw,offers,gatewayUrl:gateway.url,gatewayToken:'gateway-token',stateDir:root,replication:2
    });
    assert.equal(again.deduplicated_object,true);
  }finally{
    if(gateway) await gateway.close();
    for(const node of nodes) await node.agent.close();
    fs.rmSync(root,{recursive:true,force:true});
  }
});
