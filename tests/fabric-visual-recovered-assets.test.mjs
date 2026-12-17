import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {inspectVisualCustody} from '../systemia/mcp/fabric-visual-custody-inventory.mjs';
import {visualCustodyFingerprint,openVisualRecovery} from '../systemia/mcp/fabric-visual-recovery.mjs';
import {materializeVisualBundle} from '../systemia/mcp/fabric-visual-materialization.mjs';
import {openRecoveredVisualAssets} from '../systemia/mcp/fabric-visual-recovered-assets.mjs';
const origin='https://fixture.invalid/visuals';
const campaign=JSON.parse(fs.readFileSync(new URL('../systemia/graphics-command/campaigns/website-audit-attention.json',import.meta.url),'utf8'));
function fixture(fn){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'visual-recovered-assets-'));
 const sessions=[];
 try{
  const auth=path.join(root,'authority');fs.mkdirSync(auth);fs.chmodSync(auth,0o755);
  const lockPath=path.join(auth,'visual.lock');fs.writeFileSync(lockPath,'');fs.chmodSync(lockPath,0o644);
  const stateDir=path.join(root,'state');fs.mkdirSync(stateDir,{mode:0o700});
  fs.writeFileSync(path.join(stateDir,'index.html'),'historical landing');
  fs.writeFileSync(path.join(stateDir,'index.json'),'{"count":0}');
  const options={stateDir,origin,lockOptions:{lockPath,ownerUid:process.getuid()}};
  const inventory=()=>inspectVisualCustody(options);
  const seed=materializeVisualBundle({...options,kind:'campaign',input:campaign,expectedFingerprint:visualCustodyFingerprint(inventory(),origin)});
  assert.equal(seed.status,'materialized',JSON.stringify(seed));
  const before=inventory(),expectedFingerprint=seed.candidateFingerprint;
  const asset=campaign.slug+'/poster-feed.svg',file=path.join(stateDir,asset);
  const entry=before.files.find(f=>f.path===asset);
  const allowedAssets=[{path:asset,sha256:entry.sha256}];
  const open=overrides=>{const s=openRecoveredVisualAssets({...options,expectedFingerprint,allowedAssets,...overrides});sessions.push(s);return s;};
  return fn({root,stateDir,options,inventory,before,expectedFingerprint,asset,file,entry,allowedAssets,open});
 }finally{for(const s of sessions)s.close();fs.rmSync(root,{recursive:true,force:true});}
}
test('exact authorized poster returns original bytes while custody and index remain unchanged',()=>fixture(f=>{
 const s=f.open();assert.equal(s.canRead,true);assert.equal(s.publicationAuthority,false);
 const r=s.readAsset(f.asset);
 assert.equal(r.status,'ok');assert.equal(r.contentType,'image/svg+xml');
 assert.equal(r.sha256,f.entry.sha256);assert.deepEqual(r.data,fs.readFileSync(f.file));
 r.data.fill(0);assert.deepEqual(s.readAsset(f.asset).data,fs.readFileSync(f.file));
 assert.deepEqual(f.inventory().files,f.before.files);
}));
test('custody alone is insufficient; unknown path or digest cannot authorize assets',()=>fixture(f=>{
 assert.equal(f.open({allowedAssets:undefined}).status,'asset_authorization_required');
 assert.equal(f.open({allowedAssets:[{path:f.asset,sha256:'0'.repeat(64)}]}).status,'asset_authorization_mismatch');
 assert.equal(f.open({allowedAssets:[{path:campaign.slug+'/absent.png',sha256:f.entry.sha256}]}).status,'asset_authorization_mismatch');
 assert.equal(f.open({expectedFingerprint:'0'.repeat(64)}).status,'witness_mismatch');
 assert.equal(f.open().canRead,true);
}));
test('unapproved images, HTML, JSON, index, traversal and encoded paths are denied',()=>fixture(f=>{
 const s=f.open();assert.equal(s.canRead,true);
 for(const name of [campaign.slug+'/poster-square.svg',campaign.slug+'/motion.html',campaign.slug+'/campaign.json','index.json','../secret.png',campaign.slug+'/../poster-feed.svg',campaign.slug+'/%70oster-feed.svg',f.file]){
  assert.equal(s.readAsset(name).status,'asset_not_authorized',name);
 }
 s.close();
 for(const name of [campaign.slug+'/motion.html',campaign.slug+'/manifest.json','index.html','../secret.png']){
  assert.equal(f.open({allowedAssets:[{path:name,sha256:f.entry.sha256}]}).status,'asset_authorization_invalid');
 }
}));
test('same-size asset replacement, symlink and hardlink never return unverified bytes',()=>fixture(f=>{
 const s=f.open(),bytes=fs.readFileSync(f.file);
 const changed=Buffer.from(bytes);changed[0]^=1;fs.writeFileSync(f.file,changed);
 assert.equal(s.readAsset(f.asset).status,'asset_changed');
 fs.writeFileSync(f.file,bytes);
 assert.equal(s.readAsset(f.asset).status,'ok');
 const outside=path.join(f.root,'outside.svg');fs.writeFileSync(outside,bytes);
 fs.unlinkSync(f.file);fs.symlinkSync(outside,f.file);
 assert.equal(s.readAsset(f.asset).status,'asset_changed');fs.unlinkSync(f.file);
 fs.linkSync(outside,f.file);
 assert.equal(s.readAsset(f.asset).status,'asset_changed');
}));
test('reader holds exclusive custody until explicit close, and closed readers cannot read',()=>fixture(f=>{
 const a=f.open();assert.equal(a.canRead,true);
 const b=f.open();assert.equal(b.canRead,false);assert.equal(b.status,'standby');
 const other=openVisualRecovery({...f.options,expectedFingerprint:f.expectedFingerprint});
 try{assert.equal(other.canRecover,false);assert.equal(other.authority,'contended');}finally{other.close();}
 a.close();a.close();assert.equal(a.readAsset(f.asset).status,'closed');
 const successor=f.open();assert.equal(successor.canRead,true);assert.equal(successor.readAsset(f.asset).status,'ok');
 assert.deepEqual(f.inventory().files,f.before.files);
}));
