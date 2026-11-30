#!/usr/bin/env node
// Read-only candidate comparison, not approval or historical reconstruction.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {makeCandidate,MAX_BYTES} from './etopo-subset.mjs';
const [dir]=process.argv.slice(2);
if(!dir||process.argv.length!==3)throw Error('usage: review-etopo-subset.mjs CAPTURE_DIRECTORY');
const bytes=await readFile(join(dir,'source.csv'));
if(bytes.length>MAX_BYTES)throw Error('subset_size');
const sha256=createHash('sha256').update(bytes).digest('hex');
const rebuilt=makeCandidate(new TextDecoder('utf-8',{fatal:true}).decode(bytes),sha256);
const saved=JSON.parse(await readFile(join(dir,'candidate.json'),'utf8'));
if(JSON.stringify(saved)!==JSON.stringify(rebuilt))throw Error('candidate_raw_mismatch');
const receipt=JSON.parse(await readFile(join(dir,'receipt.json'),'utf8'));
if(receipt.sha256!==sha256||receipt.bytes!==bytes.length||receipt.samples!==1152||receipt.status!=='candidate_review_required')throw Error('receipt_mismatch');
const samples=rebuilt.samples;
const scenarios=[-130,-125,0,50].map(seaLevelM=>({
 seaLevelM,landCells:samples.filter(s=>s.elevationM>seaLevelM).length,
 waterCells:samples.filter(s=>s.elevationM<=seaLevelM).length,
 newlyExposedCells:samples.filter(s=>s.elevationM<=0&&s.elevationM>seaLevelM).length,
 newlyFloodedCells:samples.filter(s=>s.elevationM>0&&s.elevationM<=seaLevelM).length
}));
console.log(JSON.stringify({status:'candidate_consistency_checked_not_approved',sourceSha256:sha256,samples:samples.length,scenarios,classification:'modern ETOPO ice-surface sensitivity, not historical reconstruction',reviewed:false,productionModified:false},null,2));
