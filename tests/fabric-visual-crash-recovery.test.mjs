// Independent process SIGKILL qualification; not a power-loss simulation.
// All state, locks, fault injection and cleanup are confined to synthetic fixtures.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {inspectVisualCustody} from '../systemia/mcp/fabric-visual-custody-inventory.mjs';
import {visualCustodyFingerprint,openVisualRecovery} from '../systemia/mcp/fabric-visual-recovery.mjs';
import {materializeVisualBundle} from '../systemia/mcp/fabric-visual-materialization.mjs';

const origin='https://fixture.invalid/visuals';
const campaign=JSON.parse(fs.readFileSync(new URL('../systemia/graphics-command/campaigns/website-audit-attention.json',import.meta.url),'utf8'));
const moduleUrl=new URL('../systemia/mcp/fabric-visual-materialization.mjs',import.meta.url).href;
const rendererUrl=new URL('../systemia/graphics-command/commercial-renderer.mjs',import.meta.url).href;
const childSource=`
import fs from 'node:fs';
import path from 'node:path';
import {materializeVisualBundle} from ${JSON.stringify(moduleUrl)};
import {buildCommercialCampaign} from ${JSON.stringify(rendererUrl)};
const {opts,phase,marker}=JSON.parse(process.argv[1]);
const kill=()=>{fs.writeFileSync(marker,phase,{flag:'wx'});process.kill(process.pid,'SIGKILL');};
if(phase==='before_rename'){
 opts.renderer=(raw,config)=>{buildCommercialCampaign(raw,config);kill();};
}else if(phase==='after_rename'){
 const rename=fs.renameSync;
 const target=path.join(opts.stateDir,opts.input.slug);
 fs.renameSync=(from,to)=>{rename(from,to);if(to===target)kill();};
}else{throw Error('invalid fixture phase');}
const result=materializeVisualBundle(opts);
console.error(JSON.stringify(result));process.exitCode=7;
`;
function fixture(fn){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'visual-crash-'));
 try{
  const auth=path.join(root,'authority');fs.mkdirSync(auth);fs.chmodSync(auth,0o755);
  const lockPath=path.join(auth,'visual.lock');fs.writeFileSync(lockPath,'');fs.chmodSync(lockPath,0o644);
  const stateDir=path.join(root,'state');fs.mkdirSync(stateDir,{mode:0o700});
  fs.writeFileSync(path.join(stateDir,'index.html'),'fixture landing');
  fs.writeFileSync(path.join(stateDir,'index.json'),'{"count":0}');
  const base={stateDir,origin,lockOptions:{lockPath,ownerUid:process.getuid()}};
  const inventory=()=>inspectVisualCustody(base);
  const initial=inventory();assert.equal(initial.ok,true);
  const seed={...campaign,id:'historical-fixture',slug:'historical-fixture'};
  const old=materializeVisualBundle({...base,kind:'campaign',input:seed,expectedFingerprint:visualCustodyFingerprint(initial,origin)});
  assert.equal(old.status,'materialized',JSON.stringify(old));
  const prior=inventory(),witness=old.candidateFingerprint;
  const opts={...base,kind:'campaign',input:campaign,expectedFingerprint:witness};
  const run=()=>materializeVisualBundle(opts);
  const recover=(expectedFingerprint=witness)=>openVisualRecovery({...base,expectedFingerprint});
  const crash=phase=>{
   const marker=path.join(root,phase);
   const child=spawnSync(process.execPath,['--input-type=module','-e',childSource,JSON.stringify({opts,phase,marker})],{encoding:'utf8',timeout:30000});
   assert.ifError(child.error);assert.equal(child.signal,'SIGKILL',child.stderr);
   assert.equal(fs.readFileSync(marker,'utf8'),phase);
  };
  const orphans=()=>fs.readdirSync(root).filter(n=>n.startsWith('.visual-stage-'));
  return fn({root,stateDir,inventory,prior,witness,run,recover,crash,orphans});
 }finally{fs.rmSync(root,{recursive:true,force:true});}
}
test('SIGKILL after real rendering but before rename preserves old witness and permits explicit retry',()=>fixture(f=>{
 f.crash('before_rename');
 assert.deepEqual(f.inventory().files,f.prior.files);
 assert.equal(fs.existsSync(path.join(f.stateDir,campaign.slug)),false);
 assert.equal(f.orphans().length,1);
 const s=f.recover();
 try{assert.equal(s.canRecover,true);assert.equal(s.readIndex().count,1);}
 finally{s.close();}
 const retry=f.run();assert.equal(retry.status,'materialized',JSON.stringify(retry));
 const after=f.inventory();assert.equal(after.ok,true);
 assert.deepEqual(after.files.filter(x=>!x.path.startsWith(campaign.slug+'/')),f.prior.files);
 assert.equal(f.orphans().length,1); // no unauthorized orphan adoption or cleanup
}));
test('SIGKILL immediately after rename leaves a complete candidate but prior witness cannot authorize it',()=>fixture(f=>{
 f.crash('after_rename');
 const after=f.inventory();assert.equal(after.ok,true,JSON.stringify(after.issues));
 assert.equal(after.bundles.length,2);
 assert.deepEqual(after.files.filter(x=>!x.path.startsWith(campaign.slug+'/')),f.prior.files);
 assert.equal(f.orphans().length,1);
 const stale=f.recover();try{assert.equal(stale.canRecover,false);assert.equal(stale.admission,'witness_mismatch');}finally{stale.close();}
 assert.equal(f.run().status,'witness_mismatch');
 assert.deepEqual(f.inventory().files,after.files);
 // Explicit fixture-only witness replacement demonstrates successor recovery;
 // this is NOT a production witness authorization or an automatic promotion.
 const candidate=visualCustodyFingerprint(after,origin);
 const successor=f.recover(candidate);
 try{assert.equal(successor.canRecover,true);assert.equal(successor.readIndex().count,2);}
 finally{successor.close();}
 assert.deepEqual(f.inventory().files,after.files);
}));
