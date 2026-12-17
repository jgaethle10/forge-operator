// Private content-addressed derivative archive. No signing or publication authority.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const need=(ok,reason)=>{if(!ok)throw Error(reason);};
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const budget=128*1024*1024;
function directory(p){
 need(path.isAbsolute(p)&&fs.realpathSync(p)===p,'directory_path_unsafe');
 const st=fs.lstatSync(p);need(st.isDirectory()&&st.uid===process.getuid()&&(st.mode&0o7777)===0o700,'directory_permissions_unsafe');
}
function read(p,limit){
 const fd=fs.openSync(p,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const st=fs.fstatSync(fd);
  need(st.isFile()&&st.uid===process.getuid()&&st.nlink===1&&(st.mode&0o7777)===0o600&&st.size<=limit,'file_unsafe');
  const bytes=fs.readFileSync(fd),after=fs.fstatSync(fd);
  need(bytes.length===st.size&&after.size===st.size&&after.mtimeMs===st.mtimeMs&&after.ctimeMs===st.ctimeMs,'file_changed');
  return bytes;
 }finally{fs.closeSync(fd);}
}
function write(p,b){
 const fd=fs.openSync(p,'wx',0o600);
 try{fs.writeFileSync(fd,b);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
}
function syncDir(p){const fd=fs.openSync(p,fs.constants.O_RDONLY|fs.constants.O_DIRECTORY|fs.constants.O_NOFOLLOW);try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}}
function parse(raw,archiveDigest,manifestDigest){
 need(hex(archiveDigest)&&hex(manifestDigest)&&sha(raw)===manifestDigest,'manifest_anchor_mismatch');
 const m=JSON.parse(raw);
 need(m.schema==='evercraft.visual-private-derivatives.v1'&&m.inventorySha256===archiveDigest&&m.method==='chromium-svg-image-canvas-png-v1'&&m.maxDimension===1600&&Array.isArray(m.entries)&&m.entries.length===36,'manifest_invalid');
 const roles={standalone:0,managed:0},seen=new Set(),objects=new Map();
 let logicalBytes=0;
 for(const e of m.entries){
  need(Object.hasOwn(roles,e.role)&&typeof e.sourcePath==='string'&&/^[a-z0-9-]{1,96}\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,159}\.svg$/.test(e.sourcePath)&&hex(e.sourceSha256)&&hex(e.derivativeSha256)&&e.derivativePath===e.role+'-'+String(roles[e.role]).padStart(2,'0')+'.png','entry_invalid');
  need(Number.isSafeInteger(e.bytes)&&e.bytes>=33&&e.bytes<=16*1024*1024&&[e.width,e.height].every(n=>Number.isSafeInteger(n)&&n>0&&n<=1600),'entry_dimensions_invalid');
  const id=e.role+'/'+e.sourcePath;need(!seen.has(id),'duplicate_source');seen.add(id);roles[e.role]++;
  logicalBytes+=e.bytes;need(logicalBytes<=budget,'logical_budget');
  const prior=objects.get(e.derivativeSha256);
  if(prior)need(prior.bytes===e.bytes&&prior.width===e.width&&prior.height===e.height,'object_metadata_conflict');
  else objects.set(e.derivativeSha256,e);
 }
 need(roles.standalone===18&&roles.managed===18,'role_count_invalid');
 return {m,objects,logicalBytes};
}
function checkPng(b,e){
 need(b.length===e.bytes&&sha(b)===e.derivativeSha256&&b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))&&b.toString('ascii',12,16)==='IHDR'&&b.readUInt32BE(16)===e.width&&b.readUInt32BE(20)===e.height,'object_integrity_failed');
}
function verify(root,archiveDigest,manifestDigest,complete){
 directory(root);const objectsDir=path.join(root,'objects');directory(objectsDir);
 const names=fs.readdirSync(root).sort().join(',');
 need(names===(complete?'COMPLETE.json,manifest.json,objects':'manifest.json,objects'),'archive_layout_invalid');
 const raw=read(path.join(root,'manifest.json'),1024*1024),{objects,logicalBytes}=parse(raw,archiveDigest,manifestDigest);
 const files=[...objects.keys()].map(x=>x+'.png').sort();
 need(JSON.stringify(fs.readdirSync(objectsDir).sort())===JSON.stringify(files),'object_layout_invalid');
 let physicalBytes=0;
 for(const [hash,e] of objects){
  const b=read(path.join(objectsDir,hash+'.png'),16*1024*1024);checkPng(b,e);physicalBytes+=b.length;
 }
 const receipt={schema:'evercraft.visual-private-derivative-retention.v1',inventory_sha256:archiveDigest,manifest_sha256:manifestDigest,logical_derivatives:36,unique_objects:objects.size,logical_bytes:logicalBytes,stored_png_bytes:physicalBytes,publication_authority:false,production_mutations:0,cutover_authorized:false};
 if(complete)need(read(path.join(root,'COMPLETE.json'),16384).equals(Buffer.from(JSON.stringify(receipt))),'completion_receipt_mismatch');
 return receipt;
}
export function verifyDerivativeRetention(root,archiveDigest,manifestDigest){return verify(root,archiveDigest,manifestDigest,true);}
export function retainDerivatives({source,parent,archiveDigest,manifestDigest}){
 directory(source);directory(parent);
 const raw=read(path.join(source,'manifest.json'),1024*1024),{m}=parse(raw,archiveDigest,manifestDigest);
 const root=fs.mkdtempSync(path.join(parent,'derivatives-'));let complete=false;
 try{
  fs.chmodSync(root,0o700);const objectsDir=path.join(root,'objects');fs.mkdirSync(objectsDir,{mode:0o700});
  const seen=new Set();
  for(const e of m.entries){
   const b=read(path.join(source,e.derivativePath),16*1024*1024);checkPng(b,e);
   if(!seen.has(e.derivativeSha256)){write(path.join(objectsDir,e.derivativeSha256+'.png'),b);seen.add(e.derivativeSha256);}
  }
  write(path.join(root,'manifest.json'),raw);syncDir(objectsDir);syncDir(root);
  const receipt=verify(root,archiveDigest,manifestDigest,false);
  write(path.join(root,'COMPLETE.json'),Buffer.from(JSON.stringify(receipt)));
  syncDir(root);syncDir(parent);
  const final=verifyDerivativeRetention(root,archiveDigest,manifestDigest);complete=true;
  return {...final,archive_id:path.basename(root)};
 }finally{if(!complete){fs.rmSync(root,{recursive:true,force:true});syncDir(parent);}}
}

// Snapshot only explicitly selected objects from a completed private archive.
// Manifest and object digests are independently checked before copying bytes.
export function snapshotDerivativeObjects({root,archiveDigest,manifestDigest,hashes}){
 const receipt=verifyDerivativeRetention(root,archiveDigest,manifestDigest);
 need(Array.isArray(hashes)&&hashes.length>0&&hashes.length<=36&&new Set(hashes).size===hashes.length&&hashes.every(hex),'object_selection_invalid');
 const {objects}=parse(read(path.join(root,'manifest.json'),1024*1024),archiveDigest,manifestDigest);
 const snapshots=new Map();let bytes=0;
 for(const hash of hashes){
  const e=objects.get(hash);need(e,'object_not_in_manifest');
  const b=read(path.join(root,'objects',hash+'.png'),16*1024*1024);checkPng(b,e);
  bytes+=b.length;need(bytes<=32*1024*1024,'snapshot_budget');
  snapshots.set(hash,{data:b,width:e.width,height:e.height});
 }
 need(JSON.stringify(verifyDerivativeRetention(root,archiveDigest,manifestDigest))===JSON.stringify(receipt),'retention_changed');
 return snapshots;
}
