import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {capturePeerSource,reviewPeerRejoin,inspectPeerRejoinInput} from './one-body-peer-rejoin.mjs';
import {reviewAdvancement,advancementFindings,inspectAdvancementInput,inspectOwnedSourceDrift,reconcileAdoptionObservation} from './one-body-advancement.mjs';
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
 assert.equal(advancementFindings(c).length,1);
 assert.equal(advancementFindings(c)[0].severity,'medium');
 assert.equal(advancementFindings(c)[0].finding_key,advancementFindings(a)[0].finding_key);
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
 assert.equal(result.findings.length,2);assert.equal(result.coverage_complete,false);
 fs.chmodSync(file,0o644);assert.equal(inspect().status,'held');
 fs.chmodSync(file,0o600);
 f.write('shared.mjs','dirty');assert.equal(inspect().status,'held');
});

test('owned checkout drift distinguishes divergence, ahead, behind, missing and exact source without mutation',t=>{
 const f=fixture(t);
 const inspect=upstreamRevision=>inspectOwnedSourceDrift({root:f.root,upstreamRevision});
 f.git('checkout','--detach',f.parallel);
 const before=f.git('rev-parse','HEAD');
 const a=inspect(f.head);
 assert.equal(a.status,'diverged');
 assert.equal(a.local_ahead,1);assert.equal(a.upstream_ahead,1);
 assert.equal(a.live_deployment_verified,false);
 assert.equal(a.release_authority,false);
 assert.equal(a.findings[0].human_gate_required,true);
 assert.equal(inspect(f.base).status,'local_ahead_review');
 assert.equal(inspect(f.overlap).status,'upstream_ahead');
 assert.equal(inspect(f.parallel).status,'upstream_source_matches');
 assert.equal(inspect('0'.repeat(40)).status,'ancestry_unverified');
 assert.equal(inspect(null).status,'upstream_observation_missing');
 assert.equal(f.git('rev-parse','HEAD'),before);
 assert.equal(f.git('status','--porcelain'),'');
 f.write('shared.mjs','dirty');
 assert.equal(inspect(f.parallel).status,'dirty_checkout_hold');
});

test('returning peer preserves offline histories, stale observations and dirty work',t=>{
 const f=fixture(t),now=new Date();
 f.git('checkout','--detach',f.head);
 const peer=capturePeerSource({root:f.root,node:'peer-a',now});
 f.git('checkout','--detach',f.parallel);
 const opts={root:f.root,node:'peer-b',peer,now};
 const a=reviewPeerRejoin(opts);
 assert.equal(a.status,'diverged_preserve_both');assert.equal(a.local_ahead,1);assert.equal(a.peer_ahead,1);
 assert.equal(a.execution_authority,false);assert.equal(a.peer_identity_attested,false);
 assert.equal(reviewPeerRejoin({...opts,now:new Date(+now+900001)}).status,'peer_observation_stale_missing_or_invalid');
 assert.equal(reviewPeerRejoin({...opts,peer:{...peer,node:'peer-b'}}).status,'peer_observation_stale_missing_or_invalid');
 assert.equal(reviewPeerRejoin({...opts,peer:{...peer,identity_attested:true}}).status,'peer_observation_stale_missing_or_invalid');
 assert.equal(reviewPeerRejoin({...opts,peer:{...peer,worktree_clean:false}}).status,'preserve_uncommitted_work');
 f.git('checkout','--detach',f.head);
 const parity=reviewPeerRejoin(opts);
 assert.equal(parity.status,'reported_source_parity');assert.equal(parity.live_deployment_verified,false);
 assert.equal(parity.findings.length,1);
 f.write('uncommitted.txt','must preserve');
 assert.equal(reviewPeerRejoin(opts).status,'preserve_uncommitted_work');
 assert.equal(fs.readFileSync(path.join(f.root,'uncommitted.txt'),'utf8'),'must preserve');
 fs.unlinkSync(path.join(f.root,'uncommitted.txt'));
 const outDir=fs.mkdtempSync(path.join(os.tmpdir(),'one-body-peer-'));
 t.after(()=>fs.rmSync(outDir,{recursive:true,force:true}));
 const file=path.join(outDir,'peer-source-observation.json');
 assert.equal(inspectPeerRejoinInput({...opts,outDir}).status,'peer_observation_stale_missing_or_invalid');
 fs.writeFileSync(file,JSON.stringify(peer),{mode:0o600});
 assert.equal(inspectPeerRejoinInput({...opts,outDir}).status,'reported_source_parity');
 fs.chmodSync(file,0o644);
 assert.equal(inspectPeerRejoinInput({...opts,outDir}).status,'peer_observation_stale_missing_or_invalid');
});


function meshObservation(entries){
 return {schema:'evercraft.capability-mesh.coverage.v1',
  summary:{public_product_count:entries.length},
  products:entries.map(([product_key,adoption_stage])=>({product_key,adoption_stage,
   contract_state:adoption_stage==='missing'?'missing':adoption_stage==='incomplete'?'incomplete_declaration':'complete_declaration'}))};
}
test('adoption feedback preserves baseline through unavailable scans and distinguishes deletion from repair',()=>{
 const a=reconcileAdoptionObservation({mesh:meshObservation([['repair','missing'],['remove','missing'],['stable','private_runtime']]),observedAt:'2026-12-01T00:00:00Z'});
 assert.equal(a.report.status,'baseline_established');
 assert.equal(a.report.delta,null);
 assert.equal(a.report.current_counts.declaration_debt,2);
 const hold=reconcileAdoptionObservation({previous:JSON.parse(JSON.stringify(a.next_baseline)),observedAt:'2026-12-01T00:05:00Z'});
 assert.equal(hold.report.status,'current_observation_unavailable');
 assert.equal(hold.report.delta,null);
 assert.deepEqual(hold.next_baseline,a.next_baseline);
 const b=reconcileAdoptionObservation({previous:hold.next_baseline,mesh:meshObservation([['repair','shared_runtime'],['stable','private_runtime'],['new','missing']]),observedAt:'2026-12-01T00:10:00Z'});
 assert.equal(b.report.status,'source_observations_compared');
 assert.equal(b.report.baseline_at,a.next_baseline.observed_at);
 assert.deepEqual(b.report.delta.existing_debt_closed,['repair']);
 assert.deepEqual(b.report.delta.removed_catalog_debt,['remove']);
 assert.deepEqual(b.report.delta.new_catalog_debt,['new']);
 assert.equal(b.report.delta.declaration_debt_net_change,-1);
 assert.equal(b.report.runtime_verified,false);
 assert.equal(b.report.execution_authorized,false);
 assert.equal(b.report.throughput_verified,false);
});
test('invalid observation or baseline cannot manufacture improvement',()=>{
 const mesh=meshObservation([['alpha','missing']]);
 const now='2026-12-01T00:00:00Z';
 const initial=reconcileAdoptionObservation({mesh,observedAt:now});
 const corrupt={...mesh,summary:{public_product_count:0}};
 const held=reconcileAdoptionObservation({mesh:corrupt,previous:initial.next_baseline,observedAt:now});
 assert.deepEqual(held.next_baseline,initial.next_baseline);
 assert.equal(held.report.delta,null);
 const bad=reconcileAdoptionObservation({mesh,previous:{observed_at:'2026-12-02T00:00:00Z',observation:initial.next_baseline.observation},observedAt:now});
 assert.equal(bad.report.status,'invalid_baseline_replaced');
 assert.equal(bad.report.delta,null);
 const unchanged=reconcileAdoptionObservation({mesh,previous:bad.next_baseline,observedAt:'2026-12-01T00:05:00Z'});
 assert.equal(unchanged.report.delta.declaration_debt_net_change,0);
 assert.deepEqual(unchanged.report.delta.existing_debt_closed,[]);
});
