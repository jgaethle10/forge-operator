import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {reviewAdvancement,advancementFindings,inspectAdvancementInput} from './one-body-advancement.mjs';
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'one-body-advance-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const git=(...args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 const write=(name,value)=>fs.writeFileSync(path.join(root,name),value);
 const commit=message=>{git('add','-A');git('commit','-qm',message);return git('rev-parse','HEAD')};
 git('init','-q');git('config','user.email','fixture@example.invalid');git('config','user.name','Fixture');
 write('shared.mjs','old');write('existing.mjs','keep');
 const base=commit('base');
 write('shared.mjs','new');write('research.mjs','new capability');
 const head=commit('advance');
 git('checkout','--detach',base);
 write('existing.mjs','parallel advancement');
 const parallel=commit('parallel');
 write('shared.mjs','independent shared improvement');
 const overlap=commit('overlap');
 git('checkout','--detach',head);
 write('existing.mjs','parallel advancement');
 const combined=commit('combined');
 return {root,git,write,base,head,parallel,overlap,combined,
  contribution:{key:'circular-recovery',base,head,consumers:['towi','kaidance','findmypart']}};
}
test('exact source comparison distinguishes missing, parallel overlap, and fully included advances',t=>{
 const f=fixture(t), run=installedRevision=>reviewAdvancement({...f,installedRevision});
 const a=run(f.parallel),b=run(f.overlap),c=run(f.combined);
 assert.equal(a.status,'source_update_needed');assert.equal(a.unresolved_files,2);
 assert.equal(b.status,'reconciliation_required');assert.equal(b.overlap_files,1);
 assert.equal(c.status,'exact_delta_present');assert.equal(c.unresolved_files,0);
 assert.equal(a.consumers.length,3);assert.equal(c.consumers[0].acknowledged,false);
 assert.equal(a.live_deployment_verified,false);assert.equal(c.execution_authority,false);
 assert.equal(a.consumer_coverage_complete,false);
 assert.equal(run(f.parallel).event_key,a.event_key);
 assert.equal(advancementFindings(a)[0].finding_key,advancementFindings(b)[0].finding_key);
 assert.equal(advancementFindings(a)[0].human_gate_required,true);
 assert.equal(advancementFindings(c).length,0);
 assert.throws(()=>run('0'.repeat(40)));
 assert.throws(()=>reviewAdvancement({...f,installedRevision:f.parallel,contribution:{...f.contribution,head:f.parallel,base:f.head}}));
});
test('owner input stays optional; missing refs and unsafe files fail closed without erasing other reviews',t=>{
 const f=fixture(t),outDir=fs.mkdtempSync(path.join(os.tmpdir(),'one-body-input-'));
 t.after(()=>fs.rmSync(outDir,{recursive:true,force:true}));
 const file=path.join(outDir,'advancement-review-input.json');
 const inspect=()=>inspectAdvancementInput({root:f.root,outDir});
 assert.equal(inspect().status,'not_configured');
 const manifest={schema:'evercraft.one-body.advancement-review-input.v1',contributions:[f.contribution,{...f.contribution,key:'missing',head:'0'.repeat(40)}]};
 fs.writeFileSync(file,JSON.stringify(manifest),{mode:0o600});
 let result=inspect();assert.equal(result.status,'attention_required');assert.equal(result.reviews.length,1);
 assert.equal(result.findings.length,1);assert.equal(result.coverage_complete,false);
 fs.chmodSync(file,0o644);assert.equal(inspect().status,'held');
 fs.chmodSync(file,0o600);
 f.write('shared.mjs','dirty');assert.equal(inspect().status,'held');
});
