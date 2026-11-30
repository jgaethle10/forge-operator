#!/usr/bin/env node
// Explicit owner invocation only. No scheduler, production writes, or approval.
import {createHash} from 'node:crypto';
import {mkdir,writeFile,rename,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {SOURCE_URL,MAX_BYTES,makeCandidate} from './etopo-subset.mjs';
const [root]=process.argv.slice(2);
if(!root||process.argv.length!==3)throw Error('usage: capture-etopo-subset.mjs NEW_OUTPUT_DIRECTORY');
const dir=resolve(root);
if(dir.split('/').includes('public'))throw Error('private_output_required');
await mkdir(dir,{mode:0o700}); // Must be new; no overwrite.
try{
 const response=await fetch(SOURCE_URL,{redirect:'error',signal:AbortSignal.timeout(45000),headers:{Accept:'text/csv'}});
 if(!response.ok||!response.body)throw Error('noaa_http_'+response.status);
 const declared=Number(response.headers.get('content-length')||0);
 if(declared>MAX_BYTES)throw Error('subset_size');
 const chunks=[];let n=0;
 for await(const chunk of response.body){n+=chunk.length;if(n>MAX_BYTES)throw Error('subset_size');chunks.push(Buffer.from(chunk))}
 const bytes=Buffer.concat(chunks),sha256=createHash('sha256').update(bytes).digest('hex');
 await writeFile(join(dir,'source.csv'),bytes,{flag:'wx',mode:0o600});
 const candidate=makeCandidate(new TextDecoder('utf-8',{fatal:true}).decode(bytes),sha256);
 const receipt={status:'candidate_review_required',httpStatus:response.status,sourceUrl:SOURCE_URL,bytes:n,sha256,samples:candidate.samples.length,reviewed:false,productionModified:false};
 await writeFile(join(dir,'candidate.json.tmp'),JSON.stringify(candidate,null,2)+'\n',{flag:'wx',mode:0o600});
 await rename(join(dir,'candidate.json.tmp'),join(dir,'candidate.json'));
 await writeFile(join(dir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx',mode:0o600});
 console.log(JSON.stringify(receipt));
}catch(e){
 await rm(join(dir,'candidate.json.tmp'),{force:true});
 await writeFile(join(dir,'failure.json'),JSON.stringify({status:'capture_held',error:String(e.message),productionModified:false},null,2)+'\n',{flag:'wx',mode:0o600});
 throw e;
}
