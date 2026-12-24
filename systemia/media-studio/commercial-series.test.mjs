import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {runCommercialSeries} from './commercial-series.mjs';

// Adapter-control fixtures only. No synthetic file is claimed to be a real playable master.
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function setup(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'fallen-series-test-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const manifestPath=path.join(root,'series.json'),outputRoot=path.join(root,'out');
  const jobs=['alpha','beta'].map(id=>({id,briefId:id,variants:['9:16','16:9'].map(format=>{
    const assemblyPath=id+'-'+format.replace(':','x')+'.json';
    fs.writeFileSync(path.join(root,assemblyPath),JSON.stringify({
      schema:'evercraft.fallen.commercial-assembly.v1',format,brief:{id}
    }));
    return {format,assemblyPath};
  })}));
  const manifest={schema:'evercraft.fallen.commercial-series.v1',id:'attempt-01',jobs};
  const save=()=>fs.writeFileSync(manifestPath,JSON.stringify(manifest));
  save();return {manifest,save,manifestPath,outputRoot};
}
function adapter(calls,{failPlan,failRender,badHash,badBoundary,badAudio,badClip}={}){
  return ({inputFile,dir,mode})=>{
    const input=JSON.parse(fs.readFileSync(inputFile,'utf8'));
    const key=input.brief.id+':'+input.format;
    calls.push(mode+':'+key);
    if(mode==='plan'){
      if(key===failPlan)throw Error('fixture plan failure');
      fs.writeFileSync(path.join(dir,'commercial-editable-project.json'),'{}');
      return {};
    }
    if(key===failRender)throw Error('fixture render failure');
    const videoPath=path.join(dir,'test-bytes.bin'),bytes=Buffer.from(key);
    fs.writeFileSync(videoPath,bytes);
    const audioQcReceiptPath=path.join(dir,'fixture-audio.json');
    const clipManifestPath=path.join(dir,'fixture-clip.json');
    fs.writeFileSync(audioQcReceiptPath,JSON.stringify({status:'accepted',sha256:key===badAudio?'0'.repeat(64):hash(bytes)}));
    fs.writeFileSync(clipManifestPath,JSON.stringify({media:{sha256:hash(bytes)},boundaries:{publicationAuthorityGranted:key===badClip}}));
    const receipt={schema:'evercraft.fallen.approved-commercial-render.v1',audioQcReceiptPath,clipManifestPath,
      status:'rendered_and_technically_qc_accepted',videoPath,
      mediaSha256:key===badHash?'0'.repeat(64):hash(bytes),
      boundaries:{platformPublished:false,publicationAuthorityGranted:key===badBoundary}};
    fs.writeFileSync(path.join(dir,'commercial-render-receipt.json'),JSON.stringify(receipt));
    return receipt;
  };
}
test('plan default checks all variants and never renders',t=>{
  const s=setup(t),calls=[];
  const r=runCommercialSeries({...s,invoke:adapter(calls)});
  assert.equal(r.status,'all_variants_planned');
  assert.equal(calls.length,4);assert.ok(calls.every(x=>x.startsWith('plan:')));
  assert.equal(r.customerReady,false);assert.equal(r.publicationAuthority,false);
});
test('any preflight failure blocks every render',t=>{
  const s=setup(t),calls=[];
  const r=runCommercialSeries({...s,mode:'render',invoke:adapter(calls,{failPlan:'beta:16:9'})});
  assert.equal(r.status,'preflight_blocked');assert.equal(calls.length,4);
  assert.equal(r.jobs.filter(j=>j.state==='plan_blocked').length,1);
});
test('all plans precede render; successful fixture receipts remain review only',t=>{
  const s=setup(t),calls=[];
  const r=runCommercialSeries({...s,mode:'render',invoke:adapter(calls)});
  assert.equal(r.status,'all_technical_masters_awaiting_review');
  assert.ok(calls.slice(0,4).every(x=>x.startsWith('plan:')));
  assert.ok(calls.slice(4).every(x=>x.startsWith('render:')));
  assert.ok(r.jobs.every(j=>j.mediaSha256&&j.renderReceiptSha256&&j.audioQcReceiptSha256&&j.clipManifestSha256));
  assert.equal(r.customerReady,false);assert.equal(r.externalDeliveryPerformed,false);
});
test('partial failure preserves other variant receipts',t=>{
  const s=setup(t),calls=[];
  const r=runCommercialSeries({...s,mode:'render',invoke:adapter(calls,{failRender:'alpha:9:16'})});
  assert.equal(r.status,'partial_render_blocked');
  assert.equal(r.jobs.filter(j=>j.state==='render_blocked').length,1);
  assert.equal(r.jobs.filter(j=>j.mediaSha256).length,3);
});
test('mismatched actual bytes and unsafe release boundary fail closed',t=>{
  const s=setup(t),calls=[];
  const r=runCommercialSeries({...s,mode:'render',invoke:adapter(calls,{badHash:'alpha:9:16',badBoundary:'beta:9:16'})});
  assert.equal(r.status,'partial_render_blocked');
  assert.equal(r.jobs.filter(j=>j.state==='render_blocked').length,2);
});
test('duplicate format and assembly identity mismatch rejected before execution',t=>{
  const s=setup(t),calls=[];
  s.manifest.jobs[0].variants.push(s.manifest.jobs[0].variants[0]);s.save();
  assert.throws(()=>runCommercialSeries({...s,invoke:adapter(calls)}),/series_variant_format_invalid/);
  s.manifest.jobs[0].variants.pop();s.manifest.jobs[0].briefId='wrong';s.save();
  assert.throws(()=>runCommercialSeries({...s,invoke:adapter(calls)}),/series_assembly_identity_mismatch/);
  assert.equal(calls.length,0);
});
test('prior attempt cannot be overwritten',t=>{
  const s=setup(t),calls=[];
  runCommercialSeries({...s,invoke:adapter(calls)});
  assert.throws(()=>runCommercialSeries({...s,invoke:adapter(calls)}),/EEXIST/);
  assert.equal(calls.length,4);
});

test('encoded audio and Clip handoff receipts must bind the exact master and retain release hold',t=>{
  const s=setup(t),calls=[];
  const r=runCommercialSeries({...s,mode:'render',invoke:adapter(calls,{badAudio:'alpha:9:16',badClip:'beta:16:9'})});
  assert.equal(r.status,'partial_render_blocked');
  assert.equal(r.jobs[0].blocker,'series_audio_receipt_mismatch');
  assert.equal(r.jobs[3].blocker,'series_clip_receipt_mismatch');
  assert.equal(r.jobs.filter(j=>j.state==='technical_master_only_awaiting_independent_review').length,2);
});
