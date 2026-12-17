// Isolated exact regenerated motion frame qualification; never serve archived files.
// No production publication, no retained screenshots, no external network.
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {openVisualBrowser} from './fabric-visual-browser-probe.mjs';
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

const frameNumbers=[0,15,90,180];
const frameOrder=[0,15,90,180,0,90,15,180];
const proofResults={};
let stage='initialization',position=null,api=null,settledCaptures=0,warmupDifferences=0,comparisonFailure=null;
async function main(){
 const [archive,digest,binary]=process.argv.slice(2);
 need(process.argv.length===5&&process.getuid()!==0&&Object.keys(os.networkInterfaces()).join(',')==='lo'&&os.networkInterfaces().lo.some(x=>x.address==='127.0.0.1'&&x.internal),'isolated_loopback_required');
 need(path.isAbsolute(archive||'')&&fs.realpathSync(archive)===archive&&/^[a-f0-9]{64}$/.test(digest||''),'explicit_archive_required');
 const inventoryFile=path.join(archive,'inventory.json'),st=fs.lstatSync(inventoryFile);
 need(st.isFile()&&st.uid===process.getuid()&&st.nlink===1&&!(st.mode&0o077)&&st.size<=2*1024*1024,'unsafe_inventory');
 const manifest=JSON.parse(readExact(archive,{path:'inventory.json',bytes:st.size,sha256:digest}));
 need(manifest.schema==='evercraft.visual-preservation-inventory.v1','inventory_schema_invalid');
 const work=fs.mkdtempSync(path.join(os.tmpdir(),'visual-motion-frames-'));
 let server,browser,current,allowed=0,denied=0;
 const roleFrames={};
 try{
  server=http.createServer((req,res)=>{
   const headers={'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-robots-tag':'noindex, nofollow, noarchive'};
   if(current&&req.method==='GET'&&req.url===current.url){
    allowed++;
    // Only the single exact regenerated script is permitted; no arbitrary inline script.
    res.writeHead(200,{...headers,'content-type':'text/html; charset=utf-8','content-length':current.data.length,
     'content-security-policy':"default-src 'none'; script-src 'sha256-"+current.scriptHash+"'; style-src 'unsafe-inline'; img-src data:; sandbox allow-scripts; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"});
    return res.end(current.data);
   }
   denied++;res.writeHead(404,{...headers,'content-length':0});res.end();
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const address='http://127.0.0.1:'+server.address().port;
  for(const role of ['standalone','managed']){
   const root=path.join(archive,role),expected=manifest[role]?.files;
   need(Array.isArray(expected)&&expected.length===47,'unexpected_archive');
   const verify=()=>{const actual=inspectVisualCustody({stateDir:root,origin});need(actual.ok&&JSON.stringify(sorted(actual.files))===JSON.stringify(sorted(expected)),'custody_mismatch');return actual;};
   const before=verify(),files=new Map(expected.map(e=>[e.path,e]));
   need(before.bundles.length===2,'unexpected_bundle_count');
   proofResults[role]={};roleFrames[role]={};
   browser=await openVisualBrowser({binary,profile:path.join(work,'browser-'+role)});
   await browser.configureMotionViewport();
   try{
    for(const b of before.bundles){
     need(['story','campaign'].includes(b.kind)&&!Object.hasOwn(proofResults[role],b.kind),'unexpected_bundle_kind');
     stage=role+'_'+b.kind+'_regeneration';
     const source=JSON.parse(readExact(root,files.get(b.slug+'/'+(b.kind==='story'?'story.json':'campaign.json'))));
     const old=readExact(root,files.get(b.slug+'/motion.html'));
     const generated=Buffer.from(b.kind==='story'?renderMotionStage(source):renderCommercialMotion(source));
     need(generated.equals(old),'regenerated_motion_mismatch');
     const text=new TextDecoder('utf-8',{fatal:true}).decode(generated);
     const scripts=[...text.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script\s*>/gi)];
     need(scripts.length===1&&scripts[0][0].startsWith('<script>'),'unexpected_script_shape');
     // HTML parsing normalizes CRLF. The qualified renderers use LF only.
     need(!scripts[0][1].includes('\r'),'unexpected_script_line_endings');
     current={url:'/motion/'+role+'/'+b.kind,data:generated,scriptHash:crypto.createHash('sha256').update(scripts[0][1]).digest('base64')};
     stage=role+'_'+b.kind+'_browser_admission';
     await browser.navigate(address+current.url);
     await browser.waitFor("typeof window.__evercraftRenderAt==='function'&&typeof window.__evercraftRenderFrame==='function'&&document.fonts.status==='loaded'");
     await browser.waitFor("Array.from(document.images).every(i=>i.complete&&i.naturalWidth>0&&i.naturalHeight>0)");
     need(await browser.evaluate("document.querySelectorAll('script').length===1&&document.querySelectorAll('iframe,form,object,embed,base').length===0"),'unexpected_active_markup');
     const record=new Map();let repeats=0,equivalent=0;
     const snapshot=async()=>{
      // Same fixed protocol for every API call, not retry-until-match.
      await browser.synchronizeMotionPaint();
      await delay(100);
      const warmup=sha(await browser.captureMotionFrame());
      await browser.synchronizeMotionPaint();
      await delay(400);
      const captures=[];
      for(let i=0;i<3;i++){
       await browser.synchronizeMotionPaint();
       await delay(100);
       captures.push(sha(await browser.captureMotionFrame()));
      }
      if(warmup!==captures[0])warmupDifferences++;
      if(new Set(captures).size!==1){
       comparisonFailure={kind:'unstable_settled_capture',first_second_equal:captures[0]===captures[1],second_third_equal:captures[1]===captures[2],warmup_first_equal:warmup===captures[0]};
       throw Error('settled_capture_unstable');
      }
      settledCaptures+=3;
      return captures[0];
     };
     stage=role+'_'+b.kind+'_frame_replay';
     for(const frame of frameOrder){
      position=frame;api='frame';
      await browser.evaluate('window.__evercraftRenderFrame('+frame+',30); true');
      const hash=await snapshot();
      if(record.has(frame)){need(record.get(frame)===hash,'frame_replay_mismatch');repeats++;}
      else record.set(frame,hash);
      api='time';
      await browser.evaluate('window.__evercraftRenderAt('+(frame/30)+'); true');
      need(await snapshot()===hash,'frame_time_api_mismatch');equivalent++;
     }
     need(new Set(record.values()).size>1,'motion_no_visible_change');
     roleFrames[role][b.kind]=frameNumbers.map(f=>record.get(f));
     proofResults[role][b.kind]={exact_source_bytes:true,frame_samples:record.size,repeat_frame_matches:repeats,time_api_matches:equivalent,distinct_frame_hashes:new Set(record.values()).size,visible_motion_observed:true};
     current=null;
    }
   }finally{await browser.close();browser=null;}
   verify();
  }
  stage='cross_role_comparison';
  let matching=0;
  for(const kind of ['story','campaign'])for(let i=0;i<frameNumbers.length;i++){
   need(roleFrames.standalone[kind][i]===roleFrames.managed[kind][i],'cross_role_frame_mismatch');matching++;
  }
  need(sha(fs.readFileSync(inventoryFile))===digest,'inventory_changed');
  console.log(JSON.stringify({schema:'evercraft.visual-regenerated-motion-settled-frame-proof.v1',status:'PASS',...proofResults,
   regenerated_documents:4,distinct_sample_positions:16,repeat_frame_matches:16,time_api_matches:32,cross_role_frame_matches:matching,
   fixed_capture_protocol:true,settled_captures_verified:settledCaptures,warmup_capture_differences:warmupDifferences,original_single_capture_hold_superseded_only_for_settled_protocol:true,
   restricted_generated_scripts_executed:true,archived_files_served:false,frame_dimensions:{width:540,height:960},screenshots_retained:false,
   isolated_loopback_listener_started:true,generated_document_requests:allowed,other_requests_denied:denied,archive_bytes_preserved:true,
   historical_runtime_pixel_parity_verified:false,production_motion_delivery_verified:false,publication_authority:false,production_mutations:0,cutover_authorized:false},null,2));
 }finally{
  try{await browser?.close();}finally{if(server?.listening){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}fs.rmSync(work,{recursive:true,force:true});}
 }
}
try{await main();}catch(e){const code=String(e?.message||'');console.log(JSON.stringify({status:'HOLD',stage,position,api,settled_captures_verified:settledCaptures,warmup_capture_differences:warmupDifferences,comparison_failure:comparisonFailure,reason:/^[a-z_]+$/.test(code)?code:'motion_frame_proof_failed',completed:proofResults,production_mutations:0,cutover_authorized:false},null,2));process.exitCode=2;}
