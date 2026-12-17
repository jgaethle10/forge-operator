// Offline comparison of archived motion with current trusted renderer output.
// No archive script execution, no browser, no output file or network fetch.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {inspectVisualCustody} from './fabric-visual-custody-inventory.mjs';
import {renderMotionStage} from '../visual-desk/factory.mjs';
import {renderCommercialMotion} from '../graphics-command/commercial-renderer.mjs';
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const need=(ok,code)=>{if(!ok)throw Error(code);};
const origin='https://fabric.systemiacommandcenters.com/visuals';
const sorted=entries=>entries.map(({path,bytes,sha256})=>({path,bytes,sha256})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
function readExact(root,entry){
 need(entry&&entry.bytes<=32*1024*1024,'entry_missing_or_oversized');
 const p=path.join(root,entry.path);
 need(fs.realpathSync(p)===p,'unsafe_path');
 const fd=fs.openSync(p,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const st=fs.fstatSync(fd);
  need(st.isFile()&&st.uid===process.getuid()&&st.nlink===1&&!(st.mode&0o022)&&st.size===entry.bytes,'unsafe_file');
  const b=Buffer.alloc(st.size);
  let n=0;while(n<b.length){const count=fs.readSync(fd,b,n,b.length-n,n);need(count>0,'short_read');n+=count;}
  const after=fs.fstatSync(fd);
  need(after.size===st.size&&after.mtimeMs===st.mtimeMs&&after.ctimeMs===st.ctimeMs&&sha(b)===entry.sha256,'archive_readback_mismatch');
  return b;
 }finally{fs.closeSync(fd);}
}
// Token comparison of known generated script blocks only; not an HTML parser or sanitizer.
function scriptDigests(raw){
 const text=new TextDecoder('utf-8',{fatal:true}).decode(raw);
 return [...text.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script\s*>/gi)].map(m=>sha(m[1]));
}
function summarize(archived,regenerated){
 const a=scriptDigests(archived),b=scriptDigests(regenerated);
 const oldText=archived.toString('utf8'),newText=regenerated.toString('utf8');
 return {exact_html_bytes:archived.equals(regenerated),exact_script_blocks:a.length===1&&b.length===1&&a[0]===b[0],
  archived_script_blocks:a.length,regenerated_script_blocks:b.length,
  archived_render_at_marker:oldText.includes('__evercraftRenderAt'),regenerated_render_at_marker:newText.includes('__evercraftRenderAt'),
  archived_render_frame_marker:oldText.includes('__evercraftRenderFrame'),regenerated_render_frame_marker:newText.includes('__evercraftRenderFrame')};
}
if(process.argv[2]==='--self-test'){
 const a=Buffer.from('<script>frame(0)</script>'),b=Buffer.from('<p>x</p><script>frame(0)</script>');
 need(summarize(a,a).exact_html_bytes&&summarize(a,a).exact_script_blocks,'fixture_exact_failed');
 need(!summarize(a,b).exact_html_bytes&&summarize(a,b).exact_script_blocks,'fixture_script_only_failed');
 need(!summarize(a,Buffer.from('<script>frame(1)</script>')).exact_script_blocks,'fixture_difference_failed');
 need(!summarize(Buffer.from('none'),Buffer.from('none')).exact_script_blocks,'fixture_missing_script_failed');
 console.log('MOTION_COMPARISON_FIXTURES_PASS=true');
}else try{
 const [archive,digest]=process.argv.slice(2);
 need(process.argv.length===4&&process.getuid()!==0&&path.isAbsolute(archive||'')&&fs.realpathSync(archive)===archive&&/^[a-f0-9]{64}$/.test(digest||''),'explicit_archive_required');
 const inventoryFile=path.join(archive,'inventory.json'),stat=fs.lstatSync(inventoryFile);
 need(stat.isFile()&&stat.uid===process.getuid()&&stat.nlink===1&&!(stat.mode&0o077)&&stat.size<=2*1024*1024,'unsafe_inventory');
 const raw=readExact(archive,{path:'inventory.json',bytes:stat.size,sha256:digest}),manifest=JSON.parse(raw);
 need(manifest.schema==='evercraft.visual-preservation-inventory.v1','inventory_schema_invalid');
 const results={};
 for(const role of ['standalone','managed']){
  const root=path.join(archive,role),expected=manifest[role]?.files;
  need(Array.isArray(expected)&&expected.length===47,'unexpected_archive');
  const verify=()=>{const actual=inspectVisualCustody({stateDir:root,origin});need(actual.ok&&JSON.stringify(sorted(actual.files))===JSON.stringify(sorted(expected)),'custody_mismatch');return actual;};
  const before=verify(),files=new Map(expected.map(e=>[e.path,e]));
  need(before.bundles.length===2,'unexpected_bundle_count');
  const outcomes={};
  for(const b of before.bundles){
   need(['story','campaign'].includes(b.kind)&&!Object.hasOwn(outcomes,b.kind),'unexpected_bundle_kind');
   const source=JSON.parse(readExact(root,files.get(b.slug+'/'+(b.kind==='story'?'story.json':'campaign.json'))));
   const old=readExact(root,files.get(b.slug+'/motion.html'));
   // Render using pinned repository functions; never evaluate archived markup.
   let regenerated;
   try{regenerated=Buffer.from(b.kind==='story'?renderMotionStage(source):renderCommercialMotion(source));}
   catch{outcomes[b.kind]={regeneration_succeeded:false};continue;}
   outcomes[b.kind]={regeneration_succeeded:true,...summarize(old,regenerated)};
  }
  verify();results[role]=outcomes;
 }
 need(sha(fs.readFileSync(inventoryFile))===digest,'inventory_changed');
 const all=Object.values(results).flatMap(Object.values);
 console.log(JSON.stringify({schema:'evercraft.visual-motion-source-comparison.v1',status:'MEASURED',...results,
  regenerated_documents:all.filter(x=>x.regeneration_succeeded).length,exact_html_matches:all.filter(x=>x.exact_html_bytes).length,exact_script_matches:all.filter(x=>x.exact_script_blocks).length,
  archived_script_executed:false,archive_bytes_preserved:true,browser_frame_parity_verified:false,publication_authority:false,production_mutations:0,cutover_authorized:false},null,2));
}catch(e){console.log(JSON.stringify({status:'HOLD',reason:/^[a-z_]+$/.test(e?.message||'')?e.message:'motion_comparison_failed',production_mutations:0,cutover_authorized:false}));process.exitCode=2;}
