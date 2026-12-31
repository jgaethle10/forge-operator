#!/usr/bin/env node
// Private, finite batch adapter for the existing Fallen commercial assembly.
// No scheduler, new renderer, external calls, auto-delivery or publication.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';

const ASSEMBLY=fileURLToPath(new URL('./commercial-assembly.mjs',import.meta.url));
const FORMATS=new Set(['9:16','16:9','1:1']);
const ID=/^[a-z0-9][a-z0-9-]{0,63}$/;
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const write=(file,value)=>fs.writeFileSync(file,JSON.stringify(value,null,2)+'\n',{mode:0o600,flag:'wx'});
function assert(ok,code){if(!ok)throw new Error(code);}
function hashFile(file){
  const hash=crypto.createHash('sha256'),buf=Buffer.alloc(1024*1024);
  const fd=fs.openSync(file,'r');
  try{for(let n;(n=fs.readSync(fd,buf,0,buf.length,null))>0;)hash.update(buf.subarray(0,n));}
  finally{fs.closeSync(fd);}
  return hash.digest('hex');
}
function inside(dir,file){
  const root=fs.realpathSync(dir),target=fs.realpathSync(file);
  assert(target.startsWith(root+path.sep),'series_output_outside_variant');
  assert(fs.statSync(target).isFile(),'series_output_not_file');
  return target;
}
function canonical({inputFile,dir,mode}){
  const p=spawnSync(process.execPath,['--import','tsx',ASSEMBLY,inputFile,dir,mode],{
    stdio:['ignore','ignore','pipe'],encoding:'utf8',maxBuffer:1024*1024
  });
  if(p.error||p.status!==0){
    // Keep actionable codes, never raw stderr/customer paths in the summary.
    const code=/\b((?:commercial|studio_delivery|relay_floor)_[a-z0-9_]+)\b/.exec(p.stderr||'')?.[1];
    throw new Error(code||'canonical_'+mode+'_failed');
  }
  return read(path.join(dir,mode==='plan'?'commercial-editable-project.json':'commercial-render-receipt.json'));
}
function blocker(error,fallback){
  const code=String(error?.message||'');
  return /^(?:commercial|studio_delivery|relay_floor|series|canonical)_[a-z0-9_]+$/.test(code)?code:fallback;
}
function sourcePaths(input){
  const audio=input.approvedAudio||{};
  return [...(input.brief?.sourceAssets||[]),...(audio.voices||[]),...(audio.sfx||[]),
    audio.music,audio.captions].filter(Boolean).map(x=>x.path);
}
function loadManifest(file){
  const manifest=read(file);
  assert(manifest?.schema==='evercraft.fallen.commercial-series.v1','series_schema_invalid');
  assert(typeof manifest.id==='string'&&ID.test(manifest.id),'series_id_invalid');
  assert(Array.isArray(manifest.jobs)&&manifest.jobs.length>=1&&manifest.jobs.length<=20,'series_job_count_invalid');
  const seen=new Set();
  return {id:manifest.id,jobs:manifest.jobs.map(job=>{
    assert(typeof job?.id==='string'&&ID.test(job.id)&&!seen.has(job.id),'series_job_id_invalid');
    seen.add(job.id);
    assert(typeof job.briefId==='string'&&job.briefId.length>0,'series_brief_id_missing');
    assert(Array.isArray(job.variants)&&job.variants.length>=1&&job.variants.length<=3,'series_variant_count_invalid');
    const formats=new Set();
    const variants=job.variants.map(v=>{
      assert(FORMATS.has(v?.format)&&!formats.has(v.format),'series_variant_format_invalid');
      formats.add(v.format);
      assert(typeof v.assemblyPath==='string'&&v.assemblyPath.length>0,'series_assembly_path_missing');
      const inputPath=path.resolve(path.dirname(file),v.assemblyPath);
      const bytes=fs.readFileSync(inputPath),input=JSON.parse(bytes);
      assert(input.schema==='evercraft.fallen.commercial-assembly.v1','series_assembly_schema_invalid');
      assert(input.format===v.format&&input.brief?.id===job.briefId,'series_assembly_identity_mismatch');
      assert(sourcePaths(input).every(p=>typeof p==='string'&&path.isAbsolute(p)),'series_source_paths_must_be_absolute');
      return {format:v.format,bytes,sha256:digest(bytes)};
    });
    return {id:job.id,briefId:job.briefId,variants};
  })};
}
export function runCommercialSeries({manifestPath,outputRoot,mode='plan',invoke=canonical}){
  assert(['plan','render'].includes(mode),'series_mode_invalid');
  const spec=loadManifest(path.resolve(manifestPath));
  fs.mkdirSync(outputRoot,{recursive:true,mode:0o700});
  // One immutable attempt per directory. Never overwrite a prior draft/receipt.
  const root=path.join(path.resolve(outputRoot),spec.id);
  fs.mkdirSync(root,{mode:0o700});
  const rows=[];
  const report={schema:'evercraft.fallen.commercial-series-receipt.v1',id:spec.id,mode,
    jobs:rows,status:'preflight_incomplete',customerReady:false,publicationAuthority:false,
    runtimeDispatchPerformed:false,externalDeliveryPerformed:false};
  for(const job of spec.jobs)for(const v of job.variants){
    const dir=path.join(root,job.id+'-'+v.format.replace(':','x'));
    fs.mkdirSync(dir,{mode:0o700});
    const inputFile=path.join(dir,'private-assembly.json');
    fs.writeFileSync(inputFile,v.bytes,{mode:0o600,flag:'wx'});
    rows.push({jobId:job.id,format:v.format,assemblySha256:v.sha256,
      directory:path.basename(dir),state:'pending_plan'});
  }
  const attempt=(row,phase)=>{
    const dir=path.join(root,row.directory),inputFile=path.join(dir,'private-assembly.json');
    assert(hashFile(inputFile)===row.assemblySha256,'series_assembly_changed');
    return invoke({inputFile,dir,mode:phase});
  };
  // Validate every format/campaign before spending owned compute on any render.
  for(const row of rows){
    try{
      attempt(row,'plan');
      const file=inside(path.join(root,row.directory),path.join(root,row.directory,'commercial-editable-project.json'));
      row.planSha256=hashFile(file);row.state='planned';
    }catch(error){row.state='plan_blocked';row.blocker=blocker(error,'canonical_plan_or_artifact_failed');}
  }
  if(rows.some(r=>r.state!=='planned'))report.status='preflight_blocked';
  else if(mode==='plan')report.status='all_variants_planned';
  else{
    for(const row of rows){
      try{
        const r=attempt(row,'render');
        assert(r?.schema==='evercraft.fallen.approved-commercial-render.v1'&&r.status==='rendered_and_technically_qc_accepted','series_render_not_accepted');
        assert(r.boundaries?.platformPublished===false&&r.boundaries?.publicationAuthorityGranted===false,'series_release_boundary_invalid');
        const dir=path.join(root,row.directory);
        const media=inside(dir,path.resolve(dir,r.videoPath));
        assert(hashFile(media)===r.mediaSha256,'series_media_digest_mismatch');
        const audioFile=inside(dir,path.resolve(dir,r.audioQcReceiptPath));
        const audio=read(audioFile);
        assert(audio.status==='accepted'&&audio.sha256===r.mediaSha256,'series_audio_receipt_mismatch');
        const clipFile=inside(dir,path.resolve(dir,r.clipManifestPath));
        const clip=read(clipFile);
        assert(clip.media?.sha256===r.mediaSha256&&clip.boundaries?.publicationAuthorityGranted===false,'series_clip_receipt_mismatch');
        row.audioQcReceiptSha256=hashFile(audioFile);row.clipManifestSha256=hashFile(clipFile);
        const receipt=inside(dir,path.join(dir,'commercial-render-receipt.json'));
        row.mediaSha256=r.mediaSha256;row.renderReceiptSha256=hashFile(receipt);
        row.state='technical_master_only_awaiting_independent_review';
      }catch(error){row.state='render_blocked';row.blocker=blocker(error,'canonical_render_or_artifact_failed');}
    }
    report.status=rows.every(r=>r.state==='technical_master_only_awaiting_independent_review')?
      'all_technical_masters_awaiting_review':'partial_render_blocked';
  }
  write(path.join(root,'series-receipt.json'),report);
  return report;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  try{
    const [manifestPath,outputRoot,mode='plan']=process.argv.slice(2);
    assert(manifestPath&&outputRoot,'Usage: node commercial-series.mjs <private-manifest.json> <private-output-dir> [plan|render]');
    const result=runCommercialSeries({manifestPath,outputRoot,mode});
    console.log(JSON.stringify(result,null,2));
    if(result.status.includes('blocked'))process.exitCode=2;
  }catch(error){console.error(error?.message||'series_failed');process.exitCode=2;}
}
