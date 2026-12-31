// Narrow owner-pinned synthetic arithmetic return. No general execution or new scheduler.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {createWingBundle} from './envelope.mjs';
import {pushEncryptedWingBundle,readWingDeliveryStatus} from './client.mjs';
const ID=/^[a-f0-9]{32}$/, HEX=/^[a-f0-9]{64}$/;
const url='https://fabric.systemiacommandcenters.com/api/internal/wing-courier';
const schema='evercraft.research.synthetic-return.v1';
const PUSH_LIMIT=3, ACK_LIMIT=12, OUTBOX_LIMIT=16;
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const result=status=>({status,execution_authorized:false,publication_authorized:false});
const require=(ok)=>{if(!ok)throw Error('synthetic_return_boundary');};
function dir(p){const s=fs.lstatSync(p);require(s.isDirectory()&&s.uid===process.getuid()&&!(s.mode&0o077)&&fs.realpathSync(p)===p);}
function bytes(p,max=16384){require(path.isAbsolute(p));const s=fs.lstatSync(p);require(s.isFile()&&s.uid===process.getuid()&&!(s.mode&0o077)&&s.nlink===1&&s.size<=max&&fs.realpathSync(p)===p);return fs.readFileSync(p);}
function read(p,max){return JSON.parse(bytes(p,max));}
function syncDir(p){const fd=fs.openSync(p,'r');try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}
function write(p,b){const fd=fs.openSync(p,'wx',0o600);try{fs.writeFileSync(fd,b);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}syncDir(path.dirname(p));}
// Persist each network attempt before dispatch; failed or interrupted calls consume budget.
function claim(job,kind,limit,binding,id){
 for(let n=1;n<=limit;n++){
  const p=path.join(job,kind+'-attempt-'+n+'.json');
  try{const prior=read(p);require(exactKeys(prior,['binding','id','kind','attempt'])&&prior.binding===binding&&prior.id===id&&prior.kind===kind&&prior.attempt===n);}
  catch(e){if(e.code!=='ENOENT')throw e;write(p,JSON.stringify({binding,id,kind,attempt:n})+'\n');return true;}
 }
 return false;
}
function exactKeys(obj,keys){return obj&&Object.keys(obj).sort().join(',')===keys.slice().sort().join(',');}
export function syntheticResult({challenge,requestId,requestSha256}){
 require(ID.test(requestId)&&HEX.test(requestSha256));
 require(exactKeys(challenge,['schema','mission','nonce','values','synthetic','executionAuthorized']));
 require(challenge.schema==='evercraft.research.synthetic-sum-challenge.v1'&&challenge.mission==='SYNTHETIC-RETURN-001'&&HEX.test(challenge.nonce)&&challenge.synthetic===true&&challenge.executionAuthorized===false);
 require(Array.isArray(challenge.values)&&challenge.values.length>=1&&challenge.values.length<=16&&challenge.values.every(n=>Number.isSafeInteger(n)&&Math.abs(n)<=1000000));
 return {schema:'evercraft.research.synthetic-sum-result.v1',mission:challenge.mission,nonce:challenge.nonce,requestId,requestSha256,sum:challenge.values.reduce((a,b)=>a+b,0),synthetic:true,executionAuthorized:false,scientificValidation:false};
}
// Caller holds the existing company custody lock. Fixed request only; no directory scan.
// An incomplete outbox holds for owner reconciliation instead of regenerating ciphertext.
export async function runSyntheticResearchReturn({home,cfg,push=pushEncryptedWingBundle,observe=readWingDeliveryStatus}={}){
 if(cfg?.wing!=='nextgen-research')return result('not_admitted');
 const cp=path.join(home,'.config/evercraft/research-result-return.json');
 let c;
 try{c=read(cp)}catch(e){return result(e.code==='ENOENT'?'not_admitted':'held_config');}
 try{
  dir(path.dirname(cp));
  require(exactKeys(c,['schema','requestId','requestSha256','receiptSha256','sendTokenFile','recipientPublicKeyFile','recipientKeySha256']));
  require(c.schema===schema&&ID.test(c.requestId)&&HEX.test(c.requestSha256)&&HEX.test(c.receiptSha256)&&HEX.test(c.recipientKeySha256)&&cfg.baseUrl===url);
  require(sha(bytes(c.recipientPublicKeyFile))===c.recipientKeySha256);
  require(crypto.createPublicKey(bytes(c.recipientPublicKeyFile)).asymmetricKeyType==='x25519');
  require(sha(bytes(c.sendTokenFile).toString().trim())!==sha(bytes(cfg.receiveTokenFile).toString().trim()));
  require(crypto.createPrivateKey(bytes(cfg.receiverSigningKeyFile)).asymmetricKeyType==='ed25519');
  const custody=path.join(cfg.destinationDir,c.requestId);
  try{dir(custody)}catch(e){if(e.code==='ENOENT')return result('awaiting_custody');throw e}
  const receipt=read(path.join(custody,'receipt.json'));
  const raw=bytes(path.join(custody,'challenge.json'),4096);
  require(sha(raw)===c.requestSha256&&sha(JSON.stringify(receipt))===c.receiptSha256);
  require(receipt.schema==='evercraft.systemia.wing-receive-receipt.v1'&&receipt.id===c.requestId&&receipt.fromWing==='systemia-research'&&receipt.toWing==='nextgen-research'&&receipt.kind==='work_packet'&&receipt.state==='AUTHENTICATED_BYTES_RECEIVED'&&receipt.privateCustodyVerified===true);
  require(exactKeys(receipt.authority,['execution','systemiaAdmission','production','payment','customerDelivery','publication'])&&Object.values(receipt.authority).every(v=>v===false));
  require(receipt.assets?.length===1&&receipt.assets[0].filename==='challenge.json'&&receipt.assets[0].sha256===c.requestSha256&&receipt.assets[0].bytes===raw.length);
  const response=Buffer.from(JSON.stringify(syntheticResult({challenge:JSON.parse(raw),requestId:c.requestId,requestSha256:c.requestSha256}))+'\n');
  const out=path.join(home,'.local/share/evercraft/research-courier/result-outbox');dir(out);
  const job=path.join(out,c.requestId),src=path.join(job,'source'),bundle=path.join(job,'response.wing'),metaFile=bundle+'.json',sealFile=path.join(job,'seal.json'),sent=path.join(job,'sent.json'),acked=path.join(job,'acked.json');
  const binding=sha(JSON.stringify(c));
  if(!fs.existsSync(job)){
   require(fs.readdirSync(out).length<OUTBOX_LIMIT);
   fs.mkdirSync(job,{mode:0o700});syncDir(out);
   fs.mkdirSync(src,{mode:0o700});syncDir(job);
   write(path.join(src,'result.json'),response);
   const meta=createWingBundle({sourceDir:src,output:bundle,kind:'result',filenames:['result.json'],fromWing:'nextgen-research',toWing:'systemia-research',senderSigningKeyFile:cfg.receiverSigningKeyFile,recipientPublicKeyFile:c.recipientPublicKeyFile});
   write(metaFile,JSON.stringify(meta)+'\n');
   write(sealFile,JSON.stringify({binding,resultSha256:sha(response),metaSha256:sha(bytes(metaFile)),ciphertextSha256:meta.ciphertextSha256})+'\n');
  }
  dir(job);dir(src);
  const seal=read(sealFile),meta=read(metaFile);
  require(seal.binding===binding&&seal.resultSha256===sha(response)&&sha(bytes(path.join(src,'result.json')))===seal.resultSha256&&sha(bytes(metaFile))===seal.metaSha256&&sha(bytes(bundle,256*1024))===seal.ciphertextSha256&&meta.ciphertextSha256===seal.ciphertextSha256&&meta.fromWing==='nextgen-research'&&meta.toWing==='systemia-research'&&ID.test(meta.id));
  if(fs.existsSync(acked)){const a=read(acked);require(a.id===meta.id&&a.stage==='VERIFIED_RECEIVER_ACK_RECORDED'&&HEX.test(a.receiptSha256));return result('acknowledged');}
  const args={baseUrl:url,tokenFile:c.sendTokenFile,metaFile,bundleFile:bundle,signal:AbortSignal.timeout(15000)};
  if(fs.existsSync(sent)){
   const s=read(sent);require(s.id===meta.id&&s.state==='BROKER_CIPHERTEXT_STORED');
   if(!claim(job,'ack',ACK_LIMIT,binding,meta.id))return result('held_ack_budget');
   const a=await observe(args);
   require(a.id===meta.id&&a.systemiaAdmitted===false&&a.studioProduced===false&&a.customerDeliveryAuthorized===false&&['VERIFIED_RECEIVER_ACK_RECORDED','BROKER_STORED_AWAITING_RECEIVER'].includes(a.stage));
   if(a.stage==='VERIFIED_RECEIVER_ACK_RECORDED'){require(HEX.test(a.receiptSha256));write(acked,JSON.stringify(a)+'\n');return result('acknowledged');}
   return result('awaiting_ack');
  }
  if(!claim(job,'push',PUSH_LIMIT,binding,meta.id))return result('held_push_budget');
  const s=await push(args);
  require(s.id===meta.id&&s.state==='BROKER_CIPHERTEXT_STORED'&&s.externalCustomerSendAuthorized===false);
  write(sent,JSON.stringify(s)+'\n');
  return result('returned_ciphertext');
 }catch{return result('held_return');}
}
