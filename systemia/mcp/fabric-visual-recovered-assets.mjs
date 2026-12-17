// Isolated recovered asset reader. No HTTP routes, publication or writes.
// A trusted caller supplies the independent custody fingerprint AND an
// explicit asset allowlist. Custody by itself does not authorize disclosure.
// Cooperating writers only; owner-controlled quiescent storage required.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {openVisualRecovery,visualCustodyFingerprint} from './fabric-visual-recovery.mjs';
import {inspectVisualCustody} from './fabric-visual-custody-inventory.mjs';

const TYPES=Object.freeze({'.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp'});
// Initial surface intentionally excludes HTML, JSON, landing pages and indexes.
const assetPath=v=>typeof v==='string'&&/^[a-z0-9-]{1,96}\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,159}$/.test(v)&&Object.hasOwn(TYPES,path.extname(v));
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const denied=(status)=>Object.freeze({status,canRead:false,publicationAuthority:false,close(){}});

export function openRecoveredVisualAssets({stateDir,origin,expectedFingerprint,allowedAssets,lockOptions={},ownerUid=process.getuid()}={}){
 if(!Array.isArray(allowedAssets)||!allowedAssets.length||allowedAssets.length>256)return denied('asset_authorization_required');
 const approved=new Map();
 for(const a of allowedAssets){
  if(!a||Object.keys(a).length!==2||!assetPath(a.path)||!digest(a.sha256)||approved.has(a.path))return denied('asset_authorization_invalid');
  approved.set(a.path,a.sha256);
 }
 const recovery=openVisualRecovery({stateDir,origin,expectedFingerprint,lockOptions,ownerUid});
 if(!recovery.canRecover){recovery.close();return denied(recovery.admission);}
 let retained=false;
 try{
  const inventory=inspectVisualCustody({stateDir,origin,ownerUid});
  if(!inventory.ok||visualCustodyFingerprint(inventory,origin)!==expectedFingerprint)return denied('custody_changed');
  const files=new Map(inventory.files.map(f=>[f.path,f]));
  for(const [name,hash] of approved)if(files.get(name)?.sha256!==hash)return denied('asset_authorization_mismatch');
  let closed=false;
  const session=Object.freeze({status:'admitted_readonly',canRead:true,publicationAuthority:false,
   readAsset(name){
    if(closed)return {status:'closed'};
    if(!assetPath(name)||!approved.has(name))return {status:'asset_not_authorized'};
    const expected=files.get(name);
    let fd;
    try{
     const file=path.join(stateDir,name),parent=path.dirname(file);
     if(fs.realpathSync(stateDir)!==stateDir||fs.realpathSync(parent)!==parent||fs.realpathSync(file)!==file)return {status:'asset_changed'};
     const root=fs.lstatSync(stateDir),dir=fs.lstatSync(parent),before=fs.lstatSync(file);
     if(!root.isDirectory()||root.uid!==ownerUid||(root.mode&0o7777)!==0o700||
        !dir.isDirectory()||dir.uid!==ownerUid||(dir.mode&0o022)!==0||
        !before.isFile()||before.uid!==ownerUid||before.nlink!==1||(before.mode&0o022)!==0||before.size!==expected.bytes)return {status:'asset_changed'};
     fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
     const opened=fs.fstatSync(fd);
     if(opened.dev!==before.dev||opened.ino!==before.ino||opened.size!==before.size||
        !opened.isFile()||opened.uid!==ownerUid||opened.nlink!==1||(opened.mode&0o022)!==0)return {status:'asset_changed'};
     const data=Buffer.alloc(expected.bytes);let offset=0;
     while(offset<data.length){
      const n=fs.readSync(fd,data,offset,data.length-offset,offset);
      if(n===0)return {status:'asset_changed'};
      offset+=n;
     }
     const after=fs.fstatSync(fd);
     if(after.size!==opened.size||after.mtimeMs!==opened.mtimeMs||after.ctimeMs!==opened.ctimeMs||
        crypto.createHash('sha256').update(data).digest('hex')!==expected.sha256)return {status:'asset_changed'};
     return {status:'ok',data,contentType:TYPES[path.extname(name)],sha256:expected.sha256};
    }catch{return {status:'asset_changed'};}
    finally{if(fd!==undefined)fs.closeSync(fd);}
   },
   close(){if(!closed){closed=true;recovery.close();}}
  });
  retained=true;return session;
 }catch{return denied('custody_changed');}
 finally{if(!retained)recovery.close();}
}
