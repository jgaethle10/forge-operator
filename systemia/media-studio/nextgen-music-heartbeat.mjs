#!/usr/bin/env node
// NextGen-only, fail-closed music worker attached to EXISTING Systemia Core
// supervisor cadence. This NEVER starts a heartbeat, writes a score, calls a
// generative provider, schedules rendering, or changes approved audio.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const MUSIC='evercraft.music.nextgen-engineering.v1';
const PIANO='630efc0e8206ec7a6f4f0dac41634ab2a34da7f518f9f90be0b339b4e5a2015e';
const DIGEST=/^[a-f0-9]{64}$/;
const REPO=path.resolve(fileURLToPath(new URL('../../',import.meta.url)));
const hash=b=>createHash('sha256').update(b).digest('hex');
const nowIso=date=>new Date(date).toISOString();
function safeFile(filename,max=524288){
 const file=path.resolve(filename);
 const parts=file.split(path.sep).filter(Boolean);
 let item=path.isAbsolute(file)?path.parse(file).root:'.';
 for(const part of parts){
  item=path.join(item,part);
  const s=fs.lstatSync(item);
  if(s.isSymbolicLink())throw Error('music_symlink_refused');
 }
 const info=fs.statSync(file);
 if(!info.isFile()||info.size<2||info.size>max||(info.mode&0o077)!==0)
  throw Error('music_private_receipt_invalid');
 return fs.readFileSync(file);
}
function privateDir(dirname){
 const dir=path.resolve(dirname);
 if(dir===REPO||dir.startsWith(REPO+path.sep))throw Error('music_output_inside_source_refused');
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const s=fs.lstatSync(dir);
 if(!s.isDirectory()||s.isSymbolicLink()||(s.mode&0o077)!==0)
  throw Error('music_output_untrusted');
 return dir;
}
function atomic(file,obj){
 const target=path.resolve(file),dir=privateDir(path.dirname(target));
 if(path.dirname(target)!==dir)throw Error('music_output_path_untrusted');
 if(fs.existsSync(target)&&fs.lstatSync(target).isSymbolicLink())
  throw Error('music_output_symlink_refused');
 const tmp=target+'.'+process.pid+'.'+randomBytes(5).toString('hex')+'.tmp';
 try{fs.writeFileSync(tmp,JSON.stringify(obj,null,2)+'\n',{flag:'wx',mode:0o600});fs.renameSync(tmp,target)}
 finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
}
export function classifyHeartbeat(report,now=new Date()){
 if(report?.schema!=='evercraft.kaidance.company-heartbeat.v1'||
    report?.heartbeat_seconds!==300||
    report?.source_authority!=='github_canonical'||
    report?.observed_at==null||
    !Number.isInteger(report?.tick)||
    report.tick!==Math.floor(Date.parse(report.observed_at)/300000))throw Error('music_not_authoritative_company_receipt');
 const at=Date.parse(report.observed_at),age=+new Date(now)-at;
 if(!Number.isFinite(at)||age< -60000||age>900000)throw Error('music_company_heartbeat_stale');
 if(report?.production_mutations!==0&&report?.production_mutations!==undefined)
  throw Error('music_company_receipt_unsafe');
 return {tick:Math.floor(at/300000),observed_at:report.observed_at};
}
export function classifyQA(receipt){
 if(receipt?.schema!=='evercraft.music.pitched-audition.v16'||
    receipt?.status!=='AUDIBLE_PITCH_GATE_PASSED_ARTISTIC_HOLD'||
    receipt?.canonical_piano_sha256_reference!==PIANO||
    receipt?.original_source_git_hashes_verified!==true||
    receipt?.canonical_piano_imported!==false||
    receipt?.human_listening_approved!==false||
    receipt?.commercial_release_approved!==false||
    receipt?.performed_true_legato!==false||
    receipt?.sample_based_events!==17||receipt?.held_score_events!==30||
    receipt?.source_mappings_audibly_verified!==12||
    !Array.isArray(receipt.source_custody)||receipt.source_custody.length!==12||
    !receipt.source_custody.every(r=>typeof r.corrected_frequency_error_cents==='number'&&
      Number.isFinite(r.corrected_frequency_error_cents)&&Math.abs(r.corrected_frequency_error_cents)<=35)||
    !receipt.output_sha256||Object.keys(receipt.output_sha256).length!==11||
    !Object.values(receipt.output_sha256).every(s=>typeof s==='string'&&DIGEST.test(s)))
  throw Error('music_acoustic_qa_receipt_untrusted');
 return {registered_source_notes:12,sample_events:17,held_score_events:30,
  verified_source_digest_claims:11,artist_accepted:false};
}
function mediaSnapshot(dir,outputs,previous){
 const folder=path.resolve(dir),root=fs.realpathSync(folder);
 if(!fs.statSync(root).isDirectory())throw Error('music_audio_directory_invalid');
 const fingerprints=[],files=Object.entries(outputs);
 let sizeSum=0;
 for(const [name,digest] of files){
  if(!/^V16_[a-zA-Z0-9_]+\.wav$/.test(name))throw Error('music_untrusted_audio_filename');
  const file=path.join(root,name),st=fs.lstatSync(file);
  if(!st.isFile()||st.isSymbolicLink()||st.size>16000000||st.size<1000000)
   throw Error('music_wav_identity_untrusted');
  sizeSum+=st.size;
  if(sizeSum>180000000)throw Error('music_io_budget_exceeded');
  fingerprints.push([name,st.size,Math.round(st.mtimeMs),digest]);
 }
 const signature=hash(JSON.stringify(fingerprints));
 if(previous?.media_signature===signature&&previous?.media_verified===true)
  return {media_signature:signature,media_verified:true,media_rehashed:false};
 for(const [name,digest] of files){
  const bytes=fs.readFileSync(path.join(root,name));
  if(hash(bytes)!==digest)throw Error('music_wav_sha256_mismatch:'+name);
 }
 return {media_signature:signature,media_verified:true,media_rehashed:true};
}
export function planMusicCycle({heartbeat,qa,qaSha,previous=null,now=new Date(),media=null}){
 const pulse=classifyHeartbeat(heartbeat,now),quality=classifyQA(qa);
 if(previous?.schema&&previous.schema!==MUSIC)throw Error('music_state_schema_invalid');
 if(Number.isInteger(previous?.tick)&&previous.tick>pulse.tick)
  throw Error('music_heartbeat_rollback');
 const duplicate=previous?.tick===pulse.tick&&previous?.qa_sha256===qaSha&&
   (!media||previous.media_signature===media.media_signature);
 const sourceChange=previous?.qa_sha256!==qaSha;
 const mediaStatus=media?.media_verified?'verified_against_local_wavs':'qa_receipt_only_not_media_reverified';
 const work=[
  {priority:0,work_key:'music:verify-original-asset-custody',
   action:media?.media_verified?'preserve_verified_24bit_waveforms_in_owned_nextgen_vault':
     'copy_v16_artifact_to_nextgen_and_hash_original_wavs',action_authorized:false},
  {priority:1,work_key:'music:performed-string-transitions',
   action:'capture_real_cello_and_violin_legato_transition_phrases',action_authorized:false},
  {priority:2,work_key:'music:founder-listening-verdict',
   action:'compare_v16_stems_with_immutable_original_steinway_offline',action_authorized:false},
  {priority:3,work_key:'music:unrecorded-instruments',
   action:'source_verify_30_held_events_including_brass_and_woodwinds',action_authorized:false}
 ];
 const observation={schema:MUSIC,observed_at:nowIso(now),heartbeat_tick:pulse.tick,
  company_heartbeat_observed_at:pulse.observed_at,source_qa_sha256:qaSha,
  source_changed:sourceChange,duplicate,media_status:mediaStatus,
  recorded_note_events:quality.sample_events,held_note_events:quality.held_score_events,
  source_qa_verified:false, // a prior QA receipt != fresh real-audio analysis
  local_media_sha256_verified:!!media?.media_verified,
  native_music_worker:'nextgen_optional_core_supervised_cycle',
  scheduler_created:false,production_changes:0,render_jobs_started:0,
  model_calls:0,outreach_sent:0,published:0,source_wav_modified:false,
  founder_listening_approved:false,autonomous_code_generation:false,
  policy:'observe_and_queue_only_systemia_human_review_required',
  work_queue:work
 };
 return {duplicate,observation,
  state:{schema:MUSIC,tick:pulse.tick,qa_sha256:qaSha,
    media_signature:media?.media_signature||null,media_verified:!!media?.media_verified,
    observed_at:nowIso(now)}};
}
export function runMusicCycle({heartbeatFile,qaFile,outDir,audioDir,now=new Date()}){
 const heartbeat=JSON.parse(safeFile(heartbeatFile));
 const raw=safeFile(qaFile,1024*1024),qa=JSON.parse(raw),qaSha=hash(raw);
 const dir=privateDir(outDir),stateFile=path.join(dir,'state.json');
 const prev=fs.existsSync(stateFile)?JSON.parse(safeFile(stateFile)):null;
 // Fail closed on old/no company pulse, even if audio is present.
 classifyHeartbeat(heartbeat,now);classifyQA(qa);
 const media=audioDir?mediaSnapshot(audioDir,qa.output_sha256,prev):null;
 const planned=planMusicCycle({heartbeat,qa,qaSha,previous:prev,now,media});
 if(planned.duplicate)return {duplicate:true,tick:planned.state.tick};
 atomic(path.join(dir,'latest.json'),planned.observation);
 atomic(path.join(dir,'queue.json'),{schema:'evercraft.music.nextgen-queue.v1',
  observed_at:planned.observation.observed_at,source_qa_sha256:qaSha,
  execution_authorized:false,candidates:planned.observation.work_queue});
 // State is LAST, after receipts, so crash can safely retry this cycle.
 atomic(stateFile,planned.state);
 return {duplicate:false,tick:planned.state.tick,
   media_status:planned.observation.media_status,
   next_action:planned.observation.work_queue[0].action};
}
const cli=process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url);
if(cli){
 const option=key=>{const i=process.argv.indexOf(key);return i>=0?process.argv[i+1]:null};
 try{
  const heartbeatFile=option('--heartbeat'),qaFile=option('--qa'),outDir=option('--out');
  if(!heartbeatFile||!qaFile||!outDir)throw Error('music_missing_mandatory_admission_binding');
  console.log(JSON.stringify(runMusicCycle({heartbeatFile,qaFile,outDir,audioDir:option('--audio-dir')})));
 }catch(e){console.error(JSON.stringify({schema:'evercraft.music.nextgen-held.v1',
   status:'held',reason:String(e?.message||e).slice(0,130)}));process.exitCode=1}
}
