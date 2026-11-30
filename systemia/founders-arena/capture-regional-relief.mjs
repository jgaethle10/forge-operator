#!/usr/bin/env node
// Owner-invoked local capture. Never overwrite source or touch live worlds.
import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {SOURCE_URL,MAX_BYTES,parseRegional} from './regional-relief.mjs';
import {regionalPreview} from './regional-preview.mjs';
const [arg]=process.argv.slice(2);
if(!arg||process.argv.length!==3)throw Error('usage: capture-regional-relief.mjs NEW_PRIVATE_DIRECTORY');
const dir=resolve(arg);if(dir.split('/').includes('public'))throw Error('private_output_required');
await mkdir(dir,{mode:0o700});
try{
 const res=await fetch(SOURCE_URL,{redirect:'error',signal:AbortSignal.timeout(60000),headers:{Accept:'text/csv'}});
 if(!res.ok||!res.body)throw Error('noaa_http_'+res.status);
 if(Number(res.headers.get('content-length')||0)>MAX_BYTES)throw Error('regional_size');
 const chunks=[];let n=0;
 for await(const chunk of res.body){n+=chunk.length;if(n>MAX_BYTES)throw Error('regional_size');chunks.push(Buffer.from(chunk))}
 const bytes=Buffer.concat(chunks),sha256=createHash('sha256').update(bytes).digest('hex');
 const save=(name,body)=>writeFile(join(dir,name),body,{flag:'wx',mode:0o600});
 await save('source.csv',bytes);
 const grid=parseRegional(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 const html=regionalPreview(grid,sha256);
 await save('candidate.json',JSON.stringify({...grid,sourceSha256:sha256},null,2)+'\n');
 await save('pacific-northwest-3d.html',html);
 const receipt={status:'candidate_preview_created',httpStatus:res.status,sourceUrl:SOURCE_URL,bytes:n,sha256,rows:grid.rows,cols:grid.cols,samples:grid.elevations.length,triangles:2*(grid.rows-1)*(grid.cols-1),minElevationM:Math.min(...grid.elevations),maxElevationM:Math.max(...grid.elevations),reviewed:false,productionModified:false,output:join(dir,'pacific-northwest-3d.html')};
 await save('receipt.json',JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt));
}catch(e){await writeFile(join(dir,'failure.json'),JSON.stringify({status:'regional_capture_held',error:String(e.message),productionModified:false},null,2)+'\n',{flag:'wx',mode:0o600});throw e}
