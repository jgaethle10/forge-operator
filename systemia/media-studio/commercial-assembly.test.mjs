import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import test from 'node:test';
import {compileApprovedCommercial,renderApprovedCommercial,assertRelayLiveDialogueApproval} from './commercial-assembly.mjs';
import {finalizeStudioDelivery} from './studio-delivery.ts';
import {runCommercialSeries} from './commercial-series.mjs';

function ffmpeg(args){
  const r=spawnSync('ffmpeg',['-nostdin','-hide_banner','-v','error',...args],{encoding:'utf8',maxBuffer:2*1024*1024});
  if(r.error||r.status!==0)throw new Error(String(r.error?.message||r.stderr));
}
function sha(file){return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');}
function approval(file,overrides={}){
  return {path:file,sha256:sha(file),rights:'owned',sourceRefs:['approved-fixture:'+path.basename(file)],
    reviewRefs:['fixture-owner-review'],...overrides};
}
function specimen(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fallen-approved-commercial-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const sources=[];
  for(let i=0;i<3;i++){
    const file=path.join(dir,'source-'+i+'.mp4');
    ffmpeg(['-y','-f','lavfi','-i','testsrc2=size=320x180:rate=30,drawbox=x='+(i*20)+':y=25:w=18:h=12:color=white:t=fill',
      '-t','1.1','-an','-c:v','mpeg4','-q:v','8',file]);
    sources.push({id:'v'+i,path:file,sha256:sha(file),mediaKind:'video',
      rights:'owned',evidenceState:'observed',
      sourceRefs:['fixture-video:'+i],subjects:['action-'+i]});
  }
  const voices=[];
  const lines=['A cleaner place.','Details matter.','Book cleaning today.'];
  for(let i=0;i<3;i++){
    const file=path.join(dir,'voice-'+i+'.wav');
    ffmpeg(['-y','-f','lavfi','-i','sine=frequency='+(330+i*80)+':sample_rate=48000',
      '-t','0.72','-af','volume=0.22','-c:a','pcm_s16le',file]);
    voices.push({...approval(file),sceneId:'beat'+i,scriptText:lines[i],
      voiceProfileId:'locked-demo-voice',durationSec:.72,offsetSec:.1});
  }
  const music=path.join(dir,'score.wav');
  ffmpeg(['-y','-f','lavfi','-i','sine=frequency=185:sample_rate=48000',
    '-t','3.1','-af','volume=0.07','-c:a','pcm_s16le',music]);
  const sound=path.join(dir,'wipe.wav');
  ffmpeg(['-y','-f','lavfi','-i','sine=frequency=660:sample_rate=48000',
    '-t','0.25','-af','volume=0.12','-c:a','pcm_s16le',sound]);
  const captions=path.join(dir,'captions.srt');
  fs.writeFileSync(captions,'1\n00:00:00,000 --> 00:00:01,000\nA cleaner place.\n\n2\n00:00:01,000 --> 00:00:02,000\nDetails matter.\n\n3\n00:00:02,000 --> 00:00:03,000\nBook cleaning today.\n');
  const brief={schema:'evercraft.fallen.commercial-brief.v1',id:'specimen-001',brand:'Test Cleaning',
    audience:'test audience',offer:'Request an estimate',durationSec:3,formats:['16:9'],
    sourceAssets:sources,scenes:sources.map((asset,i)=>({
      id:'beat'+i,beat:i===0?'hook':i===2?'cta':'proof',assetId:asset.id,
      durationSec:1,intent:'Show the subject action '+i,
      mustShowSubjects:['action-'+i],voiceLine:lines[i],
      voiceMood:'naturally spoken',scoreEnergy:.25+i*.2,scoreMood:'warmth',
      sfxCues:i===1?[{atSec:.5,description:'wipe contact'}]:[]
    }))};
  return {dir,input:{schema:'evercraft.fallen.commercial-assembly.v1',
    brief,format:'16:9',fps:30,destinations:['youtube'],title:'Test Cleaning',
    approvedAudio:{voices,music:approval(music),
      sfx:[{...approval(sound),sceneId:'beat1',atSec:1.5,durationSec:.25}],
      captions:approval(captions)}}};
}
test('creates editable video, voice, music, sound and captions tracks from actual hashed files',t=>{
  const {input}=specimen(t);
  const plan=compileApprovedCommercial(input);
  assert.equal(plan.status,'ready_to_render_not_creatively_approved_by_system');
  assert.equal(plan.deliveryRequest.qualityMode,'commercial');
  assert.deepEqual(plan.deliveryRequest.project.tracks.map(x=>x.kind),
    ['video','voice','music','sfx','captions']);
  assert.equal(plan.deliveryRequest.project.tracks[0].clips.length,3);
  assert.equal(plan.deliveryRequest.project.tracks[1].clips.length,3);
  assert.equal(plan.deliveryRequest.project.tracks[3].clips[0].startSec,1.5);
  assert.equal(plan.deliveryRequest.project.audioMaster.targetLufs,-16);
  assert.equal(plan.gates.publicationAuthorityGranted,false);
  assert.equal(plan.gates.humanListeningVerifiedBySystem,false);
});
test('rejects false audio rights, tampered voice, wrong script and unlocked identity',t=>{
  const {input}=specimen(t);
  input.approvedAudio.voices[0].rights='unknown';
  assert.throws(()=>compileApprovedCommercial(input),/rights_missing/);
  input.approvedAudio.voices[0].rights='owned';
  input.approvedAudio.voices[0].scriptText='an unrelated line';
  assert.throws(()=>compileApprovedCommercial(input),/script_mismatch/);
  input.approvedAudio.voices[0].scriptText=input.brief.scenes[0].voiceLine;
  input.approvedAudio.voices[0].voiceProfileId='';
  assert.throws(()=>compileApprovedCommercial(input),/identity_unlocked/);
  input.approvedAudio.voices[0].voiceProfileId='locked';
  fs.appendFileSync(input.approvedAudio.voices[0].path,'tampered');
  assert.throws(()=>compileApprovedCommercial(input),/hash_mismatch/);
});
test('Bella-locked commercial refuses any substitute narrator before rendering',t=>{
  const {input}=specimen(t);
  input.requiredVoiceProfileId='af_bella';
  assert.throws(()=>compileApprovedCommercial(input),/commercial_required_voice_profile_mismatch/);
  input.approvedAudio.voices.forEach(row=>{row.voiceProfileId='af_bella';});
  assert.doesNotThrow(()=>compileApprovedCommercial(input));
  input.approvedAudio.voices[1].voiceProfileId='generic-tts';
  assert.throws(()=>compileApprovedCommercial(input),/commercial_required_voice_profile_mismatch/);
});

test('missing or unapproved music, SFX, and captions cannot masquerade as customer-ready',t=>{
  const {input}=specimen(t);
  const originalSfx=input.approvedAudio.sfx[0];
  input.approvedAudio.sfx=[];
  assert.throws(()=>compileApprovedCommercial(input),/sfx_cue_count_mismatch/);
  input.approvedAudio.sfx=[originalSfx];
  const cap=input.approvedAudio.captions;
  input.approvedAudio.captions=undefined;
  assert.throws(()=>compileApprovedCommercial(input),/captions_required/);
  input.approvedAudio.captions=cap;
  input.approvedAudio.music.reviewRefs=[];
  assert.throws(()=>compileApprovedCommercial(input),/review_evidence_missing/);
});
test('renders a playable H264/AAC MP4 and requires encoded commercial audio QC', {timeout:180000},t=>{
  const {dir,input}=specimen(t);
  const result=renderApprovedCommercial(input,path.join(dir,'deliver'));
  assert.equal(result.status,'rendered_and_technically_qc_accepted');
  assert.equal(result.qualityMode,'commercial');
  assert.equal(JSON.parse(fs.readFileSync(result.audioMasterReceiptPath,'utf8')).status,'accepted');
  assert.equal(result.boundaries.platformPublished,false);
  assert.equal(result.boundaries.publicationAuthorityGranted,false);
  assert.ok(fs.statSync(result.videoPath).size>4000);
  const qc=JSON.parse(fs.readFileSync(result.audioQcReceiptPath,'utf8'));
  const manifest=JSON.parse(fs.readFileSync(result.clipManifestPath,'utf8'));
  assert.equal(qc.status,'accepted');
  assert.equal(qc.sha256,result.mediaSha256);
  assert.equal(manifest.media.sha256,result.mediaSha256);
  assert.equal(manifest.provenance.commercialAudioQcReceiptPath,result.audioQcReceiptPath);
  assert.equal(manifest.boundaries.publicationAuthorityGranted,false);
});

test('on-camera speech cannot use an unrelated standalone voice take',t=>{
  const {input}=specimen(t);
  input.brief.creativeStandard='relay-floor-v1';
  input.brief.scenes[0].onScreenDialogue={text:input.brief.scenes[0].voiceLine,
    syncAudioAssetRef:'v0',performerUseConsentRef:'consenting-performer-fixture'};
  assert.throws(()=>assertRelayLiveDialogueApproval(input),/source_not_bound_to_video/);
  input.approvedAudio.voices[0]={...approval(input.brief.sourceAssets[0].path),
    sceneId:'beat0',scriptText:input.brief.scenes[0].voiceLine,
    voiceProfileId:'source-performer',durationSec:0.72,offsetSec:0};
  assert.doesNotThrow(()=>assertRelayLiveDialogueApproval(input));
  input.approvedAudio.voices[0].scriptText='A different line, not performed on camera';
  assert.throws(()=>assertRelayLiveDialogueApproval(input),/script_mismatch/);
});


test('photo-led customer brief compiles truthful editorial-still timeline',t=>{
  const {dir,input}=specimen(t);
  const images=[];
  for(let i=0;i<3;i++){
    const file=path.join(dir,'customer-photo-fixture-'+i+'.png');
    ffmpeg(['-y','-f','lavfi','-i','color=c='+['red','green','blue'][i]+':s=320x180:r=1',
      '-frames:v','1','-update','1',file]);
    images.push({id:'photo'+i,path:file,sha256:sha(file),mediaKind:'image',
      rights:'owned',evidenceState:'observed',
      // Synthetic CI fixture only, never an actual client photograph.
      sourceRefs:['SYNTHETIC_CI_FIXTURE_ONLY:'+i],subjects:['tile-details-'+i]});
  }
  input.brief.id='photo-led-ci-test-only';
  input.brief.sourceMode='customer-photographs';
  input.brief.photoSourceTruthAcknowledged=true;
  input.brief.sourceAssets=images;
  for(let i=0;i<3;i++){
    input.brief.scenes[i].assetId=images[i].id;
    input.brief.scenes[i].mustShowSubjects=images[i].subjects;
  }
  input.brief.scenes[0].stillMotionTreatment='editorial-camera-only';
  const plan=compileApprovedCommercial(input);
  assert.equal(plan.sourceMode,'customer-photographs');
  assert.equal(plan.gates.photoOnlyMotionTruthReviewRequired,true);
  assert.equal(plan.deliveryRequest.photoEditorialMode,'source-photographs');
  assert.equal(plan.gates.publicationAuthorityGranted,false);
  assert.equal(plan.deliveryRequest.project.tracks[0].name,'Approved customer photographs');
  assert.equal(plan.deliveryRequest.project.assets.filter(x=>x.kind==='image').length,3);
  assert.equal(plan.deliveryRequest.project.tracks[0].clips.length,3);
  assert.deepEqual(plan.deliveryRequest.project.tracks[0].clips.map(x=>x.editorialPhotoMotion),
    ['slow-push','slow-pull','slow-push']);
});
test('photo-led commercial renders actual H264/AAC from image inputs with approved-audio fixtures', {timeout:180000},t=>{
  const {dir,input}=specimen(t);
  const images=[];
  for(let i=0;i<3;i++){
    const file=path.join(dir,'still-fixture-'+i+'.png');
    ffmpeg(['-y','-f','lavfi','-i','color=c='+['red','green','blue'][i]+':s=320x180:r=1',
      '-frames:v','1','-update','1',file]);
    images.push({id:'still'+i,path:file,sha256:sha(file),mediaKind:'image',
      rights:'owned',evidenceState:'observed',
      sourceRefs:['SYNTHETIC_CI_FIXTURE_ONLY:'+i],subjects:['tile-photo-'+i]});
  }
  input.brief.id='photo-led-encode-ci-only';
  input.brief.sourceMode='customer-photographs';
  input.brief.photoSourceTruthAcknowledged=true;
  input.brief.sourceAssets=images;
  for(let i=0;i<3;i++){
    input.brief.scenes[i].assetId=images[i].id;
    input.brief.scenes[i].mustShowSubjects=images[i].subjects;
  }
  input.brief.scenes[0].stillMotionTreatment='editorial-camera-only';
  const result=renderApprovedCommercial(input,path.join(dir,'photo-deliver'));
  assert.equal(result.status,'rendered_and_technically_qc_accepted');
  assert.equal(result.boundaries.photoLedRender,true);
  assert.equal(result.boundaries.publicationAuthorityGranted,false);
  const masterQcPath=path.join(dir,'photo-deliver','commercial-photo-led-encode-ci-only-16x9.master-qc.json');
  const masterQc=JSON.parse(fs.readFileSync(masterQcPath,'utf8'));
  assert.equal(masterQc.policy.maxFreezeRatio,1);
  assert.ok(masterQc.measurements.freezeRatio>0.35);
  const clipManifest=JSON.parse(fs.readFileSync(result.clipManifestPath,'utf8'));
  assert.equal(clipManifest.boundaries.photoOnlyEditorialReviewRequired,true);
  assert.ok(fs.statSync(result.videoPath).size>4000);
  const master=JSON.parse(fs.readFileSync(result.audioMasterReceiptPath,'utf8'));
  assert.equal(master.status,'accepted');
  const qc=JSON.parse(fs.readFileSync(result.audioQcReceiptPath,'utf8'));
  assert.equal(qc.status,'accepted');
  assert.equal(qc.sha256,result.mediaSha256);
});

test('live-action source cannot use the photo-editorial freeze exception',t=>{
  const {dir,input}=specimen(t);
  const compiled=compileApprovedCommercial(input);
  compiled.deliveryRequest.photoEditorialMode='source-photographs';
  assert.throws(()=>finalizeStudioDelivery({
    request:compiled.deliveryRequest,outputDir:path.join(dir,'no-bypass')
  }),/studio_delivery_photo_editorial_sources_invalid/);
});


test('finite series produces independently decoded hash-bound real fixture MP4s across commissions and formats', {timeout:480000},t=>{
  const first=specimen(t),second=specimen(t);
  const manifestPath=path.join(first.dir,'series.json'),outputRoot=path.join(first.dir,'series-output');
  const jobs=[first,second].map(({input},index)=>{
    const id='synthetic-series-fixture-'+index;
    input.brief.id=id;
    input.brief.formats=['16:9','9:16'];
    // Different encoded source bytes, not just a renamed campaign.
    if(index===1){
      const source=input.brief.sourceAssets[0];
      ffmpeg(['-y','-f','lavfi','-i','testsrc2=size=320x180:rate=30,hflip',
        '-t','1.1','-an','-c:v','mpeg4','-q:v','8',source.path]);
      source.sha256=sha(source.path);
    }
    return {id,briefId:id,variants:input.brief.formats.map(format=>{
      const assemblyPath=id+'-'+format.replace(':','x')+'.json';
      fs.writeFileSync(path.join(first.dir,assemblyPath),JSON.stringify({...input,format}));
      return {format,assemblyPath};
    })};
  });
  fs.writeFileSync(manifestPath,JSON.stringify({
    schema:'evercraft.fallen.commercial-series.v1',id:'fixture-attempt',jobs
  }));
  const report=runCommercialSeries({manifestPath,outputRoot,mode:'render'});
  assert.equal(report.status,'all_technical_masters_awaiting_review',JSON.stringify(report));
  assert.equal(report.jobs.length,4);
  assert.equal(report.customerReady,false);
  assert.equal(report.publicationAuthority,false);
  const hashes=new Set();
  for(const row of report.jobs){
    const dir=path.join(outputRoot,'fixture-attempt',row.directory);
    const receiptPath=path.join(dir,'commercial-render-receipt.json');
    const receipt=JSON.parse(fs.readFileSync(receiptPath,'utf8'));
    assert.equal(sha(receiptPath),row.renderReceiptSha256);
    assert.equal(sha(receipt.videoPath),row.mediaSha256);
    hashes.add(row.mediaSha256);
    const audio=JSON.parse(fs.readFileSync(receipt.audioQcReceiptPath,'utf8'));
    assert.equal(audio.status,'accepted');
    assert.equal(audio.sha256,row.mediaSha256);
    const clip=JSON.parse(fs.readFileSync(receipt.clipManifestPath,'utf8'));
    assert.equal(clip.media.sha256,row.mediaSha256);
    assert.equal(clip.boundaries.publicationAuthorityGranted,false);
    ffmpeg(['-xerror','-i',receipt.videoPath,'-map','0:v:0','-map','0:a:0','-f','null','-']);
    const probe=spawnSync('ffprobe',['-v','error','-show_streams','-show_format','-of','json',receipt.videoPath],{encoding:'utf8'});
    assert.equal(probe.status,0);
    const metadata=JSON.parse(probe.stdout);
    const picture=metadata.streams.find(s=>s.codec_type==='video');
    const sound=metadata.streams.find(s=>s.codec_type==='audio');
    assert.equal(picture.codec_name,'h264');
    assert.equal(sound.codec_name,'aac');
    const [w,h]=row.format.split(':').map(Number);
    assert.ok(Math.abs(picture.width/picture.height-w/h)<.01);
    assert.ok(Math.abs(Number(metadata.format.duration)-3)<.15);
  }
  assert.equal(hashes.size,4);
});
