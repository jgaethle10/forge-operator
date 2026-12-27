import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {renderEvidenceCard} from './evidence-card.mjs';

const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const formats=['feed','square','story'];
const json=value=>JSON.stringify(value,null,2)+'\n';

// Accept explicitly prepared evidence-card inputs, not arbitrary source records.
// Never write to the repository or public edge. No approval or provider calls.
export function buildEvidencePreviewBatch(stories){
  if(!Array.isArray(stories)||stories.length<1||stories.length>250)throw Error('invalid preview batch size');
  const seen=new Set();
  const entries=[];
  const assets=new Map();
  for(const story of stories){
    if(seen.has(story?.id))throw Error('duplicate evidence card identity');
    const variants=formats.map(format=>renderEvidenceCard(story,format));
    seen.add(story.id);
    const sourceBytes=json(story);
    const sourceFile=story.id+'/story.json';
    assets.set(sourceFile,sourceBytes);
    const entry={id:story.id,lane:story.lane,evidenceState:story.state,
      sourceRefs:[...story.sourceRefs],sourceFile,sourceSha256:hash(sourceBytes),
      status:'editorial_review_required',publicationAuthority:false,assets:[]};
    for(const {svg,manifest} of variants){
      const file=story.id+'/card-'+manifest.format+'.svg';
      assets.set(file,svg);
      entry.assets.push({format:manifest.format,file,sha256:hash(svg),bytes:Buffer.byteLength(svg)});
    }
    entries.push(entry);
  }
  const index={schema:'evercraft.visual-desk.evidence-preview-batch.v1',
    count:entries.length,assetCount:entries.length*formats.length,
    publicationAuthority:false,productionAuthority:false,
    handoffState:'awaiting_graphics_fallen_and_harbor_review',
    entries};
  return {index,assets};
}

export function writeEvidencePreviewBatch(stories){
  // Validate entire batch before allocating an output directory.
  const {index,assets}=buildEvidencePreviewBatch(stories);
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-evidence-preview-'));
  fs.chmodSync(dir,0o700);
  try{
    for(const [relative,bytes] of assets){
      const target=path.join(dir,relative);
      fs.mkdirSync(path.dirname(target),{recursive:true,mode:0o700});
      fs.writeFileSync(target,bytes,{flag:'wx',mode:0o600});
    }
    fs.writeFileSync(path.join(dir,'index.json'),json(index),{flag:'wx',mode:0o600});
    return {directory:dir,index};
  }catch(error){
    fs.rmSync(dir,{recursive:true,force:true});
    throw error;
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  if(process.argv.length!==3)throw Error('usage: node evidence-preview-batch.mjs <prepared-stories.json>');
  const stat=fs.statSync(process.argv[2]);
  if(!stat.isFile()||stat.size>2*1024*1024)throw Error('invalid batch input file');
  const result=writeEvidencePreviewBatch(JSON.parse(fs.readFileSync(process.argv[2],'utf8')));
  console.log(json({directory:result.directory,count:result.index.count,assetCount:result.index.assetCount,publicationAuthority:false}));
}
