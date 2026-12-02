// Explicit owner-attested producer and private transport. No scheduler, auto-signing or key generation.
import fs from 'node:fs';
import path from 'node:path';
import {createPrivateKey,createPublicKey,randomBytes,sign} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {classifyRecoveryReceipt} from './recovery-evidence-contract.mjs';

const schema='evercraft.systemia.recovery-observation.v1';
const transport='evercraft.systemia.signed-recovery-transport.v1';
const cap=32768;
const fail=()=>{throw Error('private_recovery_transport_held');};
function privateParent(file){
 const abs=path.resolve(file),dir=path.dirname(abs),st=fs.lstatSync(dir);
 if(fs.realpathSync(dir)!==dir||!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o077))fail();
 return abs;
}
function readPrivate(file){
 const abs=privateParent(file);
 const fd=fs.openSync(abs,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const st=fs.fstatSync(fd);
  if(!st.isFile()||st.uid!==process.getuid()||(st.mode&0o077)||st.nlink!==1||st.size<1||st.size>cap)fail();
  const bytes=Buffer.alloc(cap+1);let used=0;
  while(used<bytes.length){const n=fs.readSync(fd,bytes,used,bytes.length-used,null);if(!n)break;used+=n;}
  if(used!==st.size||used>cap)fail();
  return bytes.subarray(0,used);
 }finally{fs.closeSync(fd);}
}
function canonicalBase64(value,max){
 if(typeof value!=='string'||value.length>Math.ceil(max/3)*4)fail();
 const bytes=Buffer.from(value,'base64');
 if(bytes.length<1||bytes.length>max||bytes.toString('base64')!==value)fail();
 return bytes;
}
export function produceOwnerRecoveryReceipt({receipt,sequence,privateKey,nowMs,maxAgeMs}={}){
 if(!Number.isSafeInteger(sequence)||sequence<1)fail();
 if(classifyRecoveryReceipt(receipt,nowMs,maxAgeMs).status!=='scoped_recovery_observed')fail();
 // Only the allowlisted aggregate observation fields may be signed.
 const {observed_at,evidence_kind,production_connections,production_cutover,local_integrity,encrypted,
 independent_device,destination_checksum,independent_decryption,isolated_restore}=receipt;
 const {discovered_sqlite,restored_sqlite,organism_files,organism_directories}=receipt.scope;
 const {candidates,prepared,executed,compile_only,unresolved}=receipt.static_read_queries;
 const payload=Buffer.from(JSON.stringify({audience:schema,sequence,receipt:{schema,observed_at,evidence_kind,
 production_connections,production_cutover,local_integrity,encrypted,independent_device,destination_checksum,
 independent_decryption,isolated_restore,scope:{discovered_sqlite,restored_sqlite,organism_files,organism_directories},
 static_read_queries:{candidates,prepared,executed,compile_only,unresolved}}}));
 const key=privateKey?.type==='private'?privateKey:createPrivateKey(privateKey);
 if(key.asymmetricKeyType!=='ed25519'||payload.length>16384)fail();
 return Buffer.from(JSON.stringify({schema:transport,payload:payload.toString('base64'),
 signature:sign(null,payload,key).toString('base64')})+'\n');
}
export function readRecoveryTransport({receiptFile,publicKeyFile,maxAgeMs}={}){
 if(!Number.isSafeInteger(maxAgeMs)||maxAgeMs<1)fail();
 const data=JSON.parse(readPrivate(receiptFile).toString('utf8'));
 if(data.schema!==transport)fail();
 const trustedPublicKey=createPublicKey(readPrivate(publicKeyFile));
 if(trustedPublicKey.asymmetricKeyType!=='ed25519')fail();
 const signature=canonicalBase64(data.signature,64);
 if(signature.length!==64)fail();
 return {payload:canonicalBase64(data.payload,16384),signature,trustedPublicKey,maxAgeMs};
}
export function publishOwnerRecoveryReceipt({observationFile,privateKeyFile,outputFile,sequence,nowMs,maxAgeMs}={}){
 const output=privateParent(outputFile);
 const observation=JSON.parse(readPrivate(observationFile).toString('utf8'));
 const keyBytes=readPrivate(privateKeyFile);
 let bytes;
 try{bytes=produceOwnerRecoveryReceipt({receipt:observation,sequence,privateKey:keyBytes,nowMs,maxAgeMs});}
 finally{keyBytes.fill(0);}
 const temp=path.join(path.dirname(output),'.recovery-'+randomBytes(16).toString('hex')+'.tmp');
 let fd;
 try{
  fd=fs.openSync(temp,'wx',0o600);
  fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
  fs.linkSync(temp,output); // atomic no-overwrite publication
  fs.unlinkSync(temp);
  const dir=fs.openSync(path.dirname(output),'r');
  try{fs.fsyncSync(dir);}finally{fs.closeSync(dir);}
 }finally{if(fd!==undefined)fs.closeSync(fd);if(fs.existsSync(temp))fs.unlinkSync(temp);}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const [flag,observationFile,privateKeyFile,outputFile,sequence,maxAgeMs,...extra]=process.argv.slice(2);
  if(flag!=='--owner-attest'||extra.length||!observationFile||!privateKeyFile||!outputFile)fail();
  publishOwnerRecoveryReceipt({observationFile,privateKeyFile,outputFile,sequence:Number(sequence),
   nowMs:Date.now(),maxAgeMs:Number(maxAgeMs)});
  console.log('OWNER_ATTESTATION_PUBLISHED=TRUE');
 }catch{console.error('OWNER_ATTESTATION_HELD=TRUE');process.exitCode=1;}
}
