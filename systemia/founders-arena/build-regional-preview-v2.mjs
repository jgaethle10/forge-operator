#!/usr/bin/env node
// Rebuild v2 from existing regional evidence; no NOAA request or game mutation.
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {parseRegional,MAX_BYTES,SOURCE_URL} from './regional-relief.mjs';
import {regionalPreview} from './regional-preview.mjs';
import {smoothRegionalPreview} from './regional-preview-v2.mjs';
const [dir]=process.argv.slice(2);
if(!dir||process.argv.length!==3)throw Error('usage: build-regional-preview-v2.mjs CAPTURE_DIRECTORY');
const raw=await readFile(join(dir,'source.csv'));
if(raw.length>MAX_BYTES)throw Error('regional_size');
const sha=createHash('sha256').update(raw).digest('hex');
const grid=parseRegional(new TextDecoder('utf-8',{fatal:true}).decode(raw));
const candidate=JSON.parse(await readFile(join(dir,'candidate.json'),'utf8'));
const receipt=JSON.parse(await readFile(join(dir,'receipt.json'),'utf8'));
if(JSON.stringify(candidate)!==JSON.stringify({...grid,sourceSha256:sha})||receipt.sha256!==sha||receipt.bytes!==raw.length||receipt.sourceUrl!==SOURCE_URL||receipt.httpStatus!==200||receipt.samples!==3731||receipt.reviewed!==false||receipt.status!=='candidate_preview_created')throw Error('regional_evidence_mismatch');
const output=join(dir,'pacific-northwest-3d-v3.html');
const gpu=join(dir,'pacific-northwest-gpu-v3.html');
const cpu=regionalPreview(grid,sha).replace('<h1>Pacific Northwest | Terrain Lab</h1>','<h1>Pacific Northwest | Terrain V3 · reliable CPU</h1><p><a style="color:#bfe8ff" href="./pacific-northwest-gpu-v3.html">Try corrected GPU rendering (optional)</a></p>');
await writeFile(gpu,smoothRegionalPreview(grid,sha),{flag:'wx',mode:0o600});
await writeFile(output,cpu,{flag:'wx',mode:0o600});
console.log(JSON.stringify({status:'local_v2_created',sourceSha256:sha,output,samples:3731,triangles:7200,reviewed:false,productionModified:false}));
