// Server-owned encrypted journal storage. Requires a dedicated private local directory.
import {constants,openSync,closeSync,readFileSync,writeFileSync,fsyncSync,fstatSync,lstatSync,realpathSync,renameSync,unlinkSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
const MAX=8*1024*1024;
const AAD=Buffer.from('evercraft.circles.sealed-journal.v1');
function check(ok,error){if(!ok)throw Error(error);}
function privateMode(stat,mode){return stat.uid===process.getuid()&&(stat.mode&0o7777)===mode;}
function seal(value,key){
 const raw=Buffer.from(JSON.stringify(value));
 check(raw.length<=MAX,'journal_size_limit');
 const iv=randomBytes(12);
 const cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(AAD);
 const body=Buffer.concat([cipher.update(raw),cipher.final()]);
 return Buffer.concat([iv,cipher.getAuthTag(),body]);
}
function unseal(data,key){
 check(data.length>=28&&data.length<=MAX+28,'journal_size_invalid');
 const decipher=createDecipheriv('aes-256-gcm',key,data.subarray(0,12));
 decipher.setAAD(AAD);decipher.setAuthTag(data.subarray(12,28));
 return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)),decipher.final()]).toString('utf8'));
}
export class SealedCirclesStore{
 #directory;#key;
 constructor({directory,key}={}){
  check(typeof process.getuid==='function'&&typeof constants.O_NOFOLLOW==='number','posix_required');
  check(typeof directory==='string'&&directory.length>0,'private_directory_required');
  const dir=resolve(directory);
  check(realpathSync(dir)===dir,'symlink_directory_rejected');
  const stat=lstatSync(dir);
  check(stat.isDirectory()&&privateMode(stat,0o700),'private_directory_required');
  check(Buffer.isBuffer(key)&&key.length===32,'journal_key_required');
  this.#directory=dir;this.#key=Buffer.from(key);
 }
 transact(fn){
  const dir=this.#directory;
  const ds=lstatSync(dir);
  check(ds.isDirectory()&&privateMode(ds,0o700)&&realpathSync(dir)===dir,'private_directory_required');
  const lock=join(dir,'membership.lock'),target=join(dir,'membership.sealed');
  let lockFd,temp,dirFd;
  try{
   try{lockFd=openSync(lock,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);}
   catch(e){if(e.code==='EEXIST')throw Error('journal_locked');throw e;}
   dirFd=openSync(dir,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
   let current=null,fd;
   try{
    try{fd=openSync(target,constants.O_RDONLY|constants.O_NOFOLLOW);}
    catch(e){if(e.code!=='ENOENT')throw e;}
    if(fd!==undefined){
     const s=fstatSync(fd);
     check(s.isFile()&&s.nlink===1&&privateMode(s,0o600)&&s.size<=MAX+28,'journal_file_invalid');
     current=unseal(readFileSync(fd),this.#key);
    }
   }finally{if(fd!==undefined)closeSync(fd);}
   const decision=fn(current);
   check(decision&&Object.hasOwn(decision,'result')&&typeof decision.then!=='function','transaction_invalid');
   if(Object.hasOwn(decision,'next')){
    const encrypted=seal(decision.next,this.#key);
    const name=join(dir,'.membership-'+randomBytes(16).toString('hex'));
    let out;
    try{
     out=openSync(name,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
     temp=name;
     writeFileSync(out,encrypted);fsyncSync(out);
    }finally{if(out!==undefined)closeSync(out);}
    renameSync(temp,target);temp=undefined;
    try{fsyncSync(dirFd);}catch{throw Error('journal_commit_uncertain');}
   }
   return decision.result;
  }finally{
   try{if(temp!==undefined)unlinkSync(temp);}
   finally{
    try{if(dirFd!==undefined)closeSync(dirFd);}
    finally{if(lockFd!==undefined){try{closeSync(lockFd);}finally{unlinkSync(lock);}}}
   }
  }
 }
}
