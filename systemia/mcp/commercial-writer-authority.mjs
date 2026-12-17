// Linux open-file-description ownership, scoped to one Fabric runtime.
// Advisory: legacy callers do not participate. No provisioning or secret reads.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
export const COMMERCIAL_WRITER_LOCK='/var/lib/evercraft-release-authority/fabric-stateful-writer.lock';
export function acquireCommercialWriter({lockPath=COMMERCIAL_WRITER_LOCK,ownerUid=0}={}){
 let fd;
 try{
  const parent=path.dirname(lockPath);
  if(!path.isAbsolute(lockPath)||fs.realpathSync(lockPath)!==lockPath)throw Error('invalid');
  const dir=fs.lstatSync(parent),before=fs.lstatSync(lockPath);
  if(!dir.isDirectory()||dir.uid!==ownerUid||(dir.mode&0o7777)!==0o755||
    !before.isFile()||before.uid!==ownerUid||(before.mode&0o7777)!==0o644||before.nlink!==1)throw Error('invalid');
  fd=fs.openSync(lockPath,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
  const st=fs.fstatSync(fd);
  if(st.dev!==before.dev||st.ino!==before.ino||st.uid!==ownerUid||st.nlink!==1||
     !st.isFile()||(st.mode&0o7777)!==0o644)throw Error('invalid');
  // fd 3 in flock refers to the parent's same open file description. The
  // child exits immediately; the parent fd retains the kernel lock.
  const result=spawnSync('/usr/bin/flock',['--exclusive','--nonblock','--conflict-exit-code','75','3'],
   {stdio:['ignore','ignore','ignore',fd],timeout:5000});
  if(result.error||result.status!==0){
   fs.closeSync(fd);fd=undefined;
   return {acquired:false,state:result.status===75?'contended':'unavailable'};
  }
  const after=fs.lstatSync(lockPath);
  if(after.dev!==st.dev||after.ino!==st.ino||after.uid!==ownerUid||after.nlink!==1||
     !after.isFile()||(after.mode&0o7777)!==0o644)throw Error('invalid');
  return {acquired:true,state:'held',release(){if(fd!==undefined){fs.closeSync(fd);fd=undefined;}}};
 }catch{
  if(fd!==undefined)fs.closeSync(fd);
  return {acquired:false,state:'unavailable'};
 }
}
