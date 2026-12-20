import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {classifyHeartbeat,classifyQA,planMusicCycle,runMusicCycle}
  from '../systemia/media-studio/nextgen-music-heartbeat.mjs';

const PIANO='630efc0e8206ec7a6f4f0dac41634ab2a34da7f518f9f90be0b339b4e5a2015e';
const NOW=new Date('2026-11-29T18:20:00.000Z');
const pulse=(at='2026-11-29T18:19:00.000Z')=>({
 schema:'evercraft.kaidance.company-heartbeat.v1',
 source_authority:'github_canonical',heartbeat_seconds:300,
 tick:Math.floor(Date.parse(at)/300000),observed_at:at,
 production_mutations:0
});
const qa=()=>({
 schema:'evercraft.music.pitched-audition.v16',
 status:'AUDIBLE_PITCH_GATE_PASSED_ARTISTIC_HOLD',
 canonical_piano_sha256_reference:PIANO,
 original_source_git_hashes_verified:true,
 canonical_piano_imported:false,human_listening_approved:false,
 commercial_release_approved:false,performed_true_legato:false,
 sample_based_events:17,held_score_events:30,source_mappings_audibly_verified:12,
 source_custody:Array.from({length:12},(_,i)=>({corrected_frequency_error_cents:i===11?-11.74:0})),
 output_sha256:Object.fromEntries(Array.from({length:11},(_,i)=>['V16_instrument'+i+'.wav',(i+1).toString(16).padStart(64,'0')]))
});
const temp=fn=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'music-nextgen-test-'));try{return fn(root)}finally{fs.rmSync(root,{recursive:true,force:true})}};
const file=(dir,name,obj)=>{const p=path.join(dir,name);fs.writeFileSync(p,JSON.stringify(obj)+'\n',{mode:0o600});return p};

test('fresh canonical 300-second company receipt is recognized',()=>{
 const x=classifyHeartbeat(pulse(),NOW);
 assert.equal(x.tick,Math.floor(Date.parse(pulse().observed_at)/300000));
});
test('stale company pulse is rejected, no false NextGen heartbeat',()=>{
 assert.throws(()=>classifyHeartbeat(pulse('2026-11-29T17:59:00.000Z'),NOW),/stale/);
});
test('company receipt from wrong schema is refused',()=>{
 const bad=pulse();bad.schema='made-up';
 assert.throws(()=>classifyHeartbeat(bad,NOW),/not_authoritative/);
});
test('unsafe company production mutation is refused',()=>{
 const bad=pulse();bad.production_mutations=3;
 assert.throws(()=>classifyHeartbeat(bad,NOW),/unsafe/);
});
test('true V16 QA checks 12 source notes 17 events 30 holds',()=>{
 assert.deepEqual(classifyQA(qa()),{
  registered_source_notes:12,sample_events:17,held_score_events:30,
  verified_source_digest_claims:11,artist_accepted:false
 });
});
test('fake human approval cannot sneak into a source receipt',()=>{
 const x=qa();x.human_listening_approved=true;
 assert.throws(()=>classifyQA(x),/untrusted/);
});
test('wrong corrected fundamental cannot pass as perfect',()=>{
 const x=qa();x.source_custody[4].corrected_frequency_error_cents=1200;
 assert.throws(()=>classifyQA(x),/untrusted/);
});
test('piano digest is immutable',()=>{
 const x=qa();x.canonical_piano_sha256_reference='f'.repeat(64);
 assert.throws(()=>classifyQA(x),/untrusted/);
});
test('next-actions cannot authorize code change, rendering or publication',()=>{
 const p=planMusicCycle({heartbeat:pulse(),qa:qa(),qaSha:'f'.repeat(64),now:NOW});
 assert.equal(p.observation.render_jobs_started,0);
 assert.equal(p.observation.scheduler_created,false);
 assert.equal(p.observation.published,0);
 assert.equal(p.observation.work_queue.length,4);
 assert.ok(p.observation.work_queue.every(x=>x.action_authorized===false));
 assert.equal(p.observation.held_note_events,30);
});
test('same heartbeat and same source is idempotently deduplicated',()=>{
 const first=planMusicCycle({heartbeat:pulse(),qa:qa(),qaSha:'f'.repeat(64),now:NOW});
 const again=planMusicCycle({heartbeat:pulse(),qa:qa(),qaSha:'f'.repeat(64),previous:first.state,now:NOW});
 assert.equal(first.duplicate,false);assert.equal(again.duplicate,true);
});
test('new source hash on same heartbeat is re-reviewed',()=>{
 const first=planMusicCycle({heartbeat:pulse(),qa:qa(),qaSha:'f'.repeat(64),now:NOW});
 const again=planMusicCycle({heartbeat:pulse(),qa:qa(),qaSha:'e'.repeat(64),previous:first.state,now:NOW});
 assert.equal(again.duplicate,false);assert.equal(again.observation.source_changed,true);
});
test('older heartbeat cannot roll back worker state',()=>{
 const previous={schema:'evercraft.music.nextgen-engineering.v1',tick:Math.floor(+NOW/300000)+2};
 assert.throws(()=>planMusicCycle({heartbeat:pulse(),qa:qa(),qaSha:'f'.repeat(64),previous,now:NOW}),/rollback/);
});
test('private file mode and atomic output required',()=>temp(root=>{
 const hf=file(root,'heartbeat.json',pulse()),qf=file(root,'qa.json',qa());
 const out=path.join(root,'out');
 const first=runMusicCycle({heartbeatFile:hf,qaFile:qf,outDir:out,now:NOW});
 assert.equal(first.duplicate,false);
 assert.equal(fs.statSync(path.join(out,'latest.json')).mode&0o077,0);
 assert.equal(fs.statSync(path.join(out,'queue.json')).mode&0o077,0);
 const second=runMusicCycle({heartbeatFile:hf,qaFile:qf,outDir:out,now:NOW});
 assert.equal(second.duplicate,true);
 const result=JSON.parse(fs.readFileSync(path.join(out,'latest.json')));
 assert.equal(result.media_status,'qa_receipt_only_not_media_reverified');
 assert.equal(result.source_qa_verified,false);
 assert.equal(result.local_media_sha256_verified,false);
}));
test('private input must not be readable by everyone',()=>temp(root=>{
 const hf=file(root,'heartbeat.json',pulse()),qf=file(root,'qa.json',qa());
 fs.chmodSync(qf,0o644);
 assert.throws(()=>runMusicCycle({heartbeatFile:hf,qaFile:qf,outDir:path.join(root,'out'),now:NOW}),/private_receipt_invalid/);
}));
test('symlink source inputs rejected',()=>temp(root=>{
 const hf=file(root,'heartbeat.json',pulse()),qf=file(root,'qa.json',qa());
 const link=path.join(root,'link.json');fs.symlinkSync(qf,link);
 assert.throws(()=>runMusicCycle({heartbeatFile:hf,qaFile:link,outDir:path.join(root,'out'),now:NOW}),/symlink/);
}));
test('worker writes no source score or audio files',()=>temp(root=>{
 const hf=file(root,'heartbeat.json',pulse()),qf=file(root,'qa.json',qa());
 const out=path.join(root,'out');
 runMusicCycle({heartbeatFile:hf,qaFile:qf,outDir:out,now:NOW});
 assert.deepEqual(fs.readdirSync(out).sort(),['latest.json','queue.json','state.json']);
}));
