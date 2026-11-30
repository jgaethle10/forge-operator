// Read-only integration of locally captured regional evidence. No downloads or approvals.
import {readFile,lstat,realpath} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join,resolve,sep} from 'node:path';
import {parseRegional,MAX_BYTES,SOURCE_URL} from './regional-relief.mjs';
import {regionalPreview} from './regional-preview.mjs';
export async function loadRegionalEvidence(dir,{home=process.env.HOME,uid=process.getuid?.()}={}){
 if(!dir||!home||uid===undefined||uid===0)throw Error('owned_evidence_required');
 dir=resolve(dir);
 if(!dir.startsWith(resolve(home)+sep)||dir.split(sep).includes('public')||await realpath(dir)!==dir)throw Error('private_evidence_required');
 const d=await lstat(dir);if(!d.isDirectory()||d.uid!==uid||(d.mode&0o077))throw Error('private_evidence_required');
 async function bounded(name,max){const path=join(dir,name),s=await lstat(path);if(!s.isFile()||s.isSymbolicLink()||s.uid!==uid||(s.mode&0o077)||s.size>max)throw Error('unsafe_evidence_file');const bytes=await readFile(path);if(bytes.length>max)throw Error('evidence_size');return bytes}
 const raw=await bounded('source.csv',MAX_BYTES),sha=createHash('sha256').update(raw).digest('hex');
 const grid=parseRegional(new TextDecoder('utf-8',{fatal:true}).decode(raw));
 const candidate=JSON.parse(await bounded('candidate.json',MAX_BYTES)),receipt=JSON.parse(await bounded('receipt.json',8192));
 if(JSON.stringify(candidate)!==JSON.stringify({...grid,sourceSha256:sha})||receipt.sha256!==sha||receipt.bytes!==raw.length||receipt.sourceUrl!==SOURCE_URL||receipt.httpStatus!==200||receipt.samples!==3731||receipt.reviewed!==false||receipt.status!=='candidate_preview_created')throw Error('regional_evidence_mismatch');
 const html=regionalPreview(grid,sha)
 .replace('<main><small>','<main><p><a href="/" style="color:#bfe8ff">Return to civilization</a> · <a id="gameCell" href="/" style="color:#bfe8ff">Inspect selected region on strategy map</a></p><small>Selected NOAA sample maps to the nearest coarse strategy cell; it is not a buildable local parcel.</small><small>')
 .replace("const r=Math.floor(selected/g.cols),c=selected%g.cols;$('detail').textContent=", "const r=Math.floor(selected/g.cols),c=selected%g.cols;$('gameCell').href='/#geo='+encodeURIComponent((g.lat0+r*g.step)+','+(g.lon0+c*g.step));$('detail').textContent=");
 return {html,summary:{status:'candidate_readonly',samples:3731,sourceSha256:sha,gameplayTerrain:false,renderer:'cpu_canvas'}};
}
