#!/usr/bin/env node
// Read-only release-binding observation. Never starts or stops a service,
// writes a receipt, reads token files, or authorizes activation.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

const PIN=/^[a-f0-9]{40}$/;
const SERVICE='evercraft-local-organism.service';
const validTime=x=>typeof x==='number'&&Number.isFinite(x)&&x>0;

export function classifyReleaseAdmission({expected,notBefore,observedAt,processProof,receipt}={}){
 if(!PIN.test(expected||'')||!validTime(notBefore)||!validTime(observedAt)||notBefore>observedAt)
  return 'invalid_admission_request';
 if(!processProof||processProof.active!==true||processProof.stable!==true)
  return 'process_unavailable_or_changed';
 if(processProof.cwdMatches!==true||processProof.envMatches!==true||processProof.headMatches!==true)
  return 'process_release_binding_mismatch';
 if(!receipt||receipt.schema!=='evercraft.local-organism-receipt.v1')
  return 'startup_receipt_unavailable';
 if(!validTime(receipt.startedAt)||!validTime(receipt.modifiedAt)||
    receipt.startedAt>observedAt||receipt.modifiedAt>observedAt)
  return 'startup_receipt_time_invalid';
 if(receipt.startedAt<notBefore||receipt.modifiedAt<notBefore)
  return 'startup_receipt_not_fresh';
 if(receipt.release!==expected)return 'fresh_startup_receipt_release_mismatch';
 return 'release_binding_observed';
}

function boundedRead(file,max,privateFile=false){
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const st=fs.fstatSync(fd);
  if(!st.isFile()||st.uid!==process.getuid()||
     (privateFile&&((st.mode&0o077)!==0||st.nlink!==1))||st.size>max)throw Error('unsafe_file');
  const buf=Buffer.alloc(max+1);
  let used=0;
  while(used<buf.length){
   const n=fs.readSync(fd,buf,used,buf.length-used,null);
   if(!n)break;
   used+=n;
  }
  if(used>max)throw Error('read_limit');
  const after=fs.fstatSync(fd);
  if(privateFile&&(after.mtimeMs!==st.mtimeMs||after.size!==st.size))throw Error('file_changed');
  return {text:buf.subarray(0,used).toString('utf8'),modifiedAt:st.mtimeMs};
 }finally{fs.closeSync(fd)}
}

function serviceIdentity(){
 const out=execFileSync('systemctl',['--user','show',SERVICE,'-p','MainPID','-p','ActiveState'],
  {encoding:'utf8',timeout:3000,maxBuffer:4096});
 const fields=Object.fromEntries(out.trim().split('\n').map(x=>[x.slice(0,x.indexOf('=')),x.slice(x.indexOf('=')+1)]));
 const pid=Number(fields.MainPID);
 if(!Number.isSafeInteger(pid)||pid<=1||fields.ActiveState!=='active')throw Error('service_not_active');
 const proc='/proc/'+pid;
 const stat=boundedRead(proc+'/stat',8192).text;
 const start=stat.slice(stat.lastIndexOf(')')+2).trim().split(/\s+/)[19];
 if(!/^\d+$/.test(start||''))throw Error('process_identity_unavailable');
 return {pid,proc,start};
}

export function observeReleaseAdmission({expected,notBefore,home=os.userInfo().homedir}={}){
 const state=path.join(home,'.local/state/evercraft/organism');
 const release=path.join(home,'.local/share/evercraft/releases/forge-operator',String(expected||''));
 if(!PIN.test(expected||'')||!validTime(notBefore)||notBefore>Date.now())
  return {schema:'evercraft.nextgen.release-admission-observation.v1',status:'invalid_admission_request',activation_authorized:false};
 let proof={active:false,stable:false,cwdMatches:false,envMatches:false,headMatches:false};
 let receipt=null;
 try{
  const before=serviceIdentity();
  proof.active=true;
  proof.cwdMatches=fs.realpathSync(release)===release&&fs.readlinkSync(before.proc+'/cwd')===release;
  const entries=boundedRead(before.proc+'/environ',1024*1024).text.split('\0')
    .filter(x=>x.startsWith('EVERCRAFT_RELEASE_REF='));
  proof.envMatches=entries.length===1&&entries[0]==='EVERCRAFT_RELEASE_REF='+expected;
  if(proof.cwdMatches){
   proof.headMatches=execFileSync('git',['-C',release,'rev-parse','HEAD'],
    {encoding:'utf8',timeout:3000,maxBuffer:4096}).trim()===expected;
  }
  try{
   const file=boundedRead(path.join(state,'local-organism-receipt.json'),256*1024,true);
   const data=JSON.parse(file.text);
   receipt={schema:data.schema,release:data.release_ref,startedAt:Date.parse(data.started_at),modifiedAt:file.modifiedAt};
  }catch{}
  const after=serviceIdentity();
  proof.stable=after.pid===before.pid&&after.start===before.start;
 }catch{}
 const status=classifyReleaseAdmission({expected,notBefore,observedAt:Date.now(),processProof:proof,receipt});
 return {schema:'evercraft.nextgen.release-admission-observation.v1',status,
  process_active:proof.active,process_stable:proof.stable,cwd_matches:proof.cwdMatches,
  release_env_matches:proof.envMatches,git_head_matches:proof.headMatches,
  startup_receipt_present:receipt!==null,startup_receipt_matches:receipt?.release===expected,
  activation_authorized:false,execution_authorized:false};
}

if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 const args=process.argv.slice(2);
 const good=args.length===4&&args[0]==='--expected-release'&&args[2]==='--not-before'&&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(args[3]);
 const result=observeReleaseAdmission({expected:good?args[1]:'',notBefore:good?Date.parse(args[3]):NaN});
 console.log(JSON.stringify(result));
 process.exitCode=result.status==='release_binding_observed'?0:2;
}
