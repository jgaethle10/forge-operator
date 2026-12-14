import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {verifyCensusOwnerManifest} from './research-census-owner-manifest.mjs';
const sha=b=>'sha256:'+createHash('sha256').update(b).digest('hex');
function fixture(t){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'census-roots-'));t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const mkdir=p=>{fs.mkdirSync(p,{recursive:true,mode:0o700});return p};
 const scanner=path.join(home,'evercraft-research-census.py');fs.writeFileSync(scanner,'# fixture\n',{mode:0o600});
 const manifestPath=path.join(mkdir(path.join(home,'.config/evercraft')),'research-census-roots.json');
 const expectedRelease='a'.repeat(40),expectedScannerHash=sha(fs.readFileSync(scanner));
 const m={schema:'evercraft.research-census.owner-roots.v1',source_release:expectedRelease,scanner_sha256:expectedScannerHash,roots:[
  {id:'gems-evidence',path:mkdir(path.join(home,'.local/state/evercraft/gems-001'))},
  {id:'engineering-storage',path:mkdir(path.join(home,'.local/share/evercraft/storage/engineering/reviewed'))},
  {id:'research-workspace',path:mkdir(path.join(home,'.local/share/evercraft/storage/research/reviewed'))}]};
 const save=()=>{const b=JSON.stringify(m);fs.writeFileSync(manifestPath,b,{mode:0o600});return {home,manifestPath,expectedRelease,expectedScannerHash,expectedManifestHash:sha(b)}};
 return {m,save,scanner,manifestPath,home};
}
test('exact owner manifest binds scanner bytes, release and narrow roots without authority',t=>{
 const f=fixture(t),r=verifyCensusOwnerManifest(f.save());
 assert.equal(r.status,'manifest_verified');assert.deepEqual(r.roots,f.m.roots);assert.equal(r.execution_authorized,false);
});
test('manifest pin and scanner byte mismatch deny',t=>{
 const f=fixture(t),p=f.save();assert.equal(verifyCensusOwnerManifest({...p,expectedManifestHash:'sha256:'+'0'.repeat(64)}).status,'held');
 fs.appendFileSync(f.scanner,'# changed');assert.equal(verifyCensusOwnerManifest(p).status,'held');
});
test('reject parent roots, outside paths and sensitive names even with fresh digest',t=>{
 const f=fixture(t),r=f.m.roots[1],original=r.path;
 for(const p of [path.dirname(original),f.home,path.join(path.dirname(original),'customer-data')]){
  r.path=p;assert.equal(verifyCensusOwnerManifest(f.save()).status,'held');
 }
});
test('reject symlink, shared directory and extra manifest fields',t=>{
 const f=fixture(t),r=f.m.roots[2],p=r.path;
 fs.chmodSync(p,0o755);assert.equal(verifyCensusOwnerManifest(f.save()).status,'held');fs.chmodSync(p,0o700);
 fs.rmdirSync(p);fs.symlinkSync(f.m.roots[1].path,p);assert.equal(verifyCensusOwnerManifest(f.save()).status,'held');
 fs.unlinkSync(p);fs.mkdirSync(p,{mode:0o700});f.m.approved=true;assert.equal(verifyCensusOwnerManifest(f.save()).status,'held');
});
test('reject group-readable manifest and wrong release',t=>{
 const f=fixture(t),p=f.save();assert.equal(verifyCensusOwnerManifest({...p,expectedRelease:'b'.repeat(40)}).status,'held');
 fs.chmodSync(f.manifestPath,0o644);assert.equal(verifyCensusOwnerManifest(p).status,'held');
});
