// Owner-local verification only. Does not issue grants, allocate capacity,
// scan roots, or dispatch. The expected digest must come from trusted enrollment.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {CENSUS} from './research-census-admission.mjs';
const sha=b=>'sha256:'+createHash('sha256').update(b).digest('hex');
const exact=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const pin=x=>typeof x==='string'&&/^sha256:[a-f0-9]{64}$/.test(x);
const segment=/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const excluded=/secret|credential|token|customer|client|payment|buyer|private.key|commissioning/i;
function ownerDir(p,uid){
 const s=fs.lstatSync(p);
 if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==uid||(s.mode&0o077)||fs.realpathSync(p)!==p)throw Error('unsafe_directory');
}
export function verifyCensusOwnerManifest({home,manifestPath,expectedManifestHash,expectedRelease,expectedScannerHash}={}){
 try{
  if(typeof home!=='string'||!path.isAbsolute(home)||path.normalize(home)!==home||
   !pin(expectedManifestHash)||!pin(expectedScannerHash)||!/^[a-f0-9]{40}$/.test(expectedRelease||''))throw Error('missing_trusted_pins');
  const uid=process.getuid();
  const config=path.join(home,'.config/evercraft');
  if(manifestPath!==path.join(config,'research-census-roots.json'))throw Error('unexpected_manifest_path');
  ownerDir(config,uid);
  const read=(p,max,privateOnly)=>{
   if(fs.realpathSync(p)!==p)throw Error('unsafe_file');
   const fd=fs.openSync(p,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
   try{
    const s=fs.fstatSync(fd);
    if(!s.isFile()||s.uid!==uid||s.nlink!==1||s.size<1||s.size>max||(s.mode&(privateOnly?0o077:0o022)))throw Error('unsafe_file');
    const b=Buffer.alloc(max+1);let n=0;
    while(n<b.length){const k=fs.readSync(fd,b,n,b.length-n,null);if(!k)break;n+=k;}
    const z=fs.fstatSync(fd);
    if(n!==s.size||z.size!==s.size||z.mtimeMs!==s.mtimeMs||z.ctimeMs!==s.ctimeMs)throw Error('unstable_file');
    return b.subarray(0,n);
   }finally{fs.closeSync(fd)}
  };
  const raw=read(manifestPath,16384,true);
  if(sha(raw)!==expectedManifestHash)throw Error('manifest_digest_mismatch');
  const m=JSON.parse(raw.toString('utf8'));
  if(!exact(m,['schema','source_release','scanner_sha256','roots'])||m.schema!=='evercraft.research-census.owner-roots.v1'||
   m.source_release!==expectedRelease||m.scanner_sha256!==expectedScannerHash||!Array.isArray(m.roots)||m.roots.length!==CENSUS.root_ids.length)throw Error('invalid_manifest');
  if(sha(read(path.join(home,'evercraft-research-census.py'),1024*1024,false))!==expectedScannerHash)throw Error('scanner_digest_mismatch');
  const bases={'gems-evidence':path.join(home,'.local/state/evercraft'),
   'engineering-storage':path.join(home,'.local/share/evercraft/storage/engineering'),
   'research-workspace':path.join(home,'.local/share/evercraft/storage/research')};
  const roots=[];
  for(let i=0;i<CENSUS.root_ids.length;i++){
   const r=m.roots[i],id=CENSUS.root_ids[i];
   if(!exact(r,['id','path'])||r.id!==id||typeof r.path!=='string')throw Error('invalid_root');
   const name=path.basename(r.path),base=bases[id];
   if(!segment.test(name)||excluded.test(name)||r.path!==path.join(base,name)||
    (id==='gems-evidence'&&!/^gems[-_0-9]/i.test(name)))throw Error('root_outside_policy');
   ownerDir(r.path,uid);roots.push({id,path:r.path});
  }
  if(new Set(roots.map(r=>r.path)).size!==roots.length)throw Error('duplicate_root');
  return {status:'manifest_verified',root_manifest_sha256:expectedManifestHash,source_release:expectedRelease,scanner_sha256:expectedScannerHash,roots,execution_authorized:false};
 }catch{return {status:'held',reason:'owner_manifest_unverified',execution_authorized:false}}
}
