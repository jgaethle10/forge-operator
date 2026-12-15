// Component proof, independent of portfolio/network health. No production state.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {startNodeSeed} from './node-seed.mjs';
import {createResidentFabricCredentialProvider} from './fabric-resident-credentials.mjs';
import {YardOperator} from '../yard/operator.mjs';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'fabric-credential-proof-'));
let seed,yard,reservation;
const id='fabric-private-credential-proof';
const challenge=randomBytes(24).toString('hex'),visual=randomBytes(32).toString('hex');
try{
 reservation=net.createServer();
 reservation.listen(0,'127.0.0.1');
 await once(reservation,'listening');
 const port=reservation.address().port;
 fs.mkdirSync(path.join(root,'.secrets'),{mode:0o700});
 fs.writeFileSync(path.join(root,'.secrets','fabric-edge-credentials.json'),JSON.stringify({openai_challenge_token:challenge,visual_ingest_token:visual}),{mode:0o600});
 const allocatorToken=randomBytes(32).toString('hex');
 const provider=createResidentFabricCredentialProvider({root,port,enabled:true});
 seed=await startNodeSeed({root:path.join(root,'compute'),nodeId:'fabric-private-credential-proof-node',host:'127.0.0.1',port:0,allocatorToken,announce:false,residentFabricCredentialProvider:provider,residentSourceReleaseRef:'d'.repeat(40)});
 yard=new YardOperator({stateDir:path.join(root,'yard')});
 await new Promise((resolve,reject)=>reservation.close(e=>e?reject(e):resolve()));
 const record=await yard.deployRelease({deploymentId:id,releaseRef:'c'.repeat(40),workloadClass:'systemia.fabric-local-mcp.v1',capacityEndpoint:seed.endpoint,allocatorToken,input:{port},rollbackTarget:'proof:none',leaseTtlMs:120000});
 assert.equal(record.state,'ready');
 const origin='http://127.0.0.1:'+port;
 assert.equal(record.result.local_url,origin);
 const read=(route,options={})=>fetch(origin+route,{redirect:'error',signal:AbortSignal.timeout(10000),...options});
 const verify=await read('/.well-known/openai-apps-challenge');
 assert.equal(verify.status,200);
 assert.ok((await verify.text())===challenge,'verification body mismatch');
 const health=await read('/health').then(r=>r.json());
 assert.equal(health.visual_desk_ingest_ready,true);
 // Requested Yard release is c..., but runtime identity is locally bound to d....
 assert.equal(health.source_release_ref,'d'.repeat(40));
 assert.equal(health.source_release_ref_bound,true);
 assert.equal(health.deployment_receipt_ref,record.receipt.receipt_hash);
 const invalid=await read('/api/visuals/ingest',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
 assert.equal(invalid.status,401);
 const authenticated=await read('/api/visuals/ingest',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+visual},body:'{}'});
 assert.equal(authenticated.status,400);
 assert.equal((await authenticated.json()).error,'visual_transport_envelope_schema_invalid');
 assert.equal(provider({port}),null);
 const disk=fs.readFileSync(path.join(root,'yard',id+'.json'),'utf8');
 for(const data of [disk,JSON.stringify(record),JSON.stringify(health)])assert.ok(!data.includes(challenge)&&!data.includes(visual),'credential value exposed');
 await yard.stopDeployment(id,{reason:'proof_complete'});
 console.log(JSON.stringify({schema:'evercraft.fabric.private-credential-component-proof.v1',ok:true,verification_response_matched:true,visual_authentication_verified:true,unauthorized_ingest_rejected:true,invalid_envelope_rejected_before_materialization:true,credential_values_absent_from_inspected_receipts:true,one_shot_binding_consumed:true,full_organism_admission_claimed:false,production_mutations:0},null,2));
}finally{
 if(reservation?.listening)await new Promise(resolve=>reservation.close(()=>resolve()));
 if(seed)await seed.close();
 fs.rmSync(root,{recursive:true,force:true});
}
