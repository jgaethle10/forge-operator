// Isolated exact regenerated motion frame qualification; never serve archived files.
// No production publication, no retained screenshots, no external network.
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {openVisualBrowser} from './fabric-visual-browser-probe.mjs';
import path from 'node:path';
import crypto from 'node:crypto';
import {inflateSync} from 'node:zlib';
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

// Decode bounded Chromium PNGs, separating pixel changes from PNG encoding changes.
function pixels(png){
 need(png.length>=33&&png.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')),'png_invalid');
 const width=png.readUInt32BE(16),height=png.readUInt32BE(20),depth=png[24],type=png[25];
 const channels=type===2?3:type===6?4:0;
 need(width===540&&height===960&&depth===8&&channels&&png[26]===0&&png[27]===0&&png[28]===0,'png_format_unsupported');
 let pos=8,parts=[],ended=false;
 while(pos+12<=png.length){
  const size=png.readUInt32BE(pos),kind=png.toString('ascii',pos+4,pos+8);
  need(size<=png.length-pos-12,'png_chunk_invalid');
  if(kind==='IDAT')parts.push(png.subarray(pos+8,pos+8+size));
  pos+=12+size;
  if(kind==='IEND'){need(size===0,'png_end_invalid');ended=true;break;}
 }
 need(ended&&pos===png.length&&parts.length>0,'png_layout_invalid');
 const stride=width*channels,limit=(stride+1)*height;
 const filtered=inflateSync(Buffer.concat(parts),{maxOutputLength:limit});
 need(filtered.length===limit,'png_inflate_size');
 const decoded=Buffer.alloc(stride*height);
 const paeth=(a,b,c)=>{const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c;};
 for(let y=0;y<height;y++){
  const filter=filtered[y*(stride+1)];need(filter<=4,'png_filter_invalid');
  for(let x=0;x<stride;x++){
   const i=y*stride+x,a=x>=channels?decoded[i-channels]:0,b=y?decoded[i-stride]:0,c=y&&x>=channels?decoded[i-stride-channels]:0;
   const pred=filter===0?0:filter===1?a:filter===2?b:filter===3?Math.floor((a+b)/2):paeth(a,b,c);
   decoded[i]=(filtered[y*(stride+1)+1+x]+pred)&255;
  }
 }
 // Normalize RGB/RGBA to a single representation.
 if(channels===4)return decoded;
 const rgba=Buffer.alloc(width*height*4);
 for(let i=0,j=0;i<decoded.length;i+=3,j+=4){rgba[j]=decoded[i];rgba[j+1]=decoded[i+1];rgba[j+2]=decoded[i+2];rgba[j+3]=255;}
 return rgba;
}
function compare(a,b){
 let changed=0,maxDelta=0;
 for(let i=0;i<a.pixels.length;i+=4){
  let different=false;
  for(let j=0;j<4;j++){const delta=Math.abs(a.pixels[i+j]-b.pixels[i+j]);if(delta){different=true;maxDelta=Math.max(maxDelta,delta);}}
  if(different)changed++;
 }
 return {encoded_equal:a.encoded===b.encoded,pixels_equal:changed===0,changed_pixels:changed,max_channel_delta:maxDelta,dom_state_equal:a.dom===b.dom};
}
const stateExpression=String.raw`(()=>{
 const nodes=[...document.querySelectorAll('#stage, #stage *')];
 if(nodes.length>20000)throw Error('state_budget');
 return nodes.map(n=>{
  const s=getComputedStyle(n),r=n.getBoundingClientRect();
  return [n.localName,n.getAttribute('style'),s.opacity,s.transform,s.strokeDasharray,s.strokeDashoffset,s.fill,s.stroke,s.visibility,s.display,
   r.x,r.y,r.width,r.height,n.childElementCount===0?n.textContent:null];
 });
})()`;
const frameOrder=[0,15,90,180,0,90,15,180];
const proofResults={};
let stage='initialization';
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
   proofResults[role]={};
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
     const record=new Map();let repeats=0,equivalent=0,firstMismatch=null;
     async function capture(wait){
      await delay(wait);
      const png=await browser.captureMotionFrame();
      const state=await browser.evaluate(stateExpression);
      need(Array.isArray(state)&&state.length>0,'dom_state_invalid');
      return {encoded:sha(png),pixels:pixels(png),dom:sha(JSON.stringify(state))};
     }
     const render=(api,frame)=>browser.evaluate(api==='frame'?'window.__evercraftRenderFrame('+frame+',30); true':'window.__evercraftRenderAt('+(frame/30)+'); true');
     const series=async(api,frame)=>{
      await render(api,frame);
      const samples=[];
      for(const wait of [100,200,400])samples.push(await capture(wait));
      return samples;
     };
     stage=role+'_'+b.kind+'_frame_replay';
     for(const frame of frameOrder){
      await render('frame',frame);
      const f=await capture(100),prior=record.get(frame);
      if(prior){if(prior.encoded===f.encoded)repeats++;}
      else record.set(frame,f);
      await render('time',frame);
      const t=await capture(100);
      if(f.encoded===t.encoded)equivalent++;
      if((prior&&prior.encoded!==f.encoded)||f.encoded!==t.encoded){
       stage=role+'_'+b.kind+'_diagnostic';
       // Fixed additional captures; do not replace or waive the original mismatch.
       const frameSeries=await series('frame',frame),timeSeries=await series('time',frame);
       firstMismatch={frame,seconds:frame/30,initial_frame_vs_time:compare(f,t),
        initial_replay:prior?compare(prior,f):null,
        frame_capture_convergence:[compare(frameSeries[0],frameSeries[1]),compare(frameSeries[1],frameSeries[2])],
        time_capture_convergence:[compare(timeSeries[0],timeSeries[1]),compare(timeSeries[1],timeSeries[2])],
        final_frame_vs_time:compare(frameSeries[2],timeSeries[2]),
        initial_vs_later_frame:compare(f,frameSeries[2]),initial_vs_later_time:compare(t,timeSeries[2])};
       break;
      }
     }
     proofResults[role][b.kind]={exact_source_bytes:true,sampled_positions:record.size,original_repeat_matches:repeats,original_time_api_matches:equivalent,first_mismatch:firstMismatch};
     current=null;
    }
   }finally{await browser.close();browser=null;}
   verify();
  }
  stage='archive_recheck';
  need(sha(fs.readFileSync(inventoryFile))===digest,'inventory_changed');
  const outcomes=Object.values(proofResults).flatMap(Object.values);
  console.log(JSON.stringify({schema:'evercraft.visual-motion-frame-diagnostic.v1',status:'MEASURED',...proofResults,
   documents_measured:outcomes.length,documents_with_mismatch:outcomes.filter(x=>x.first_mismatch!==null).length,
   archive_bytes_preserved:true,strict_frame_qualification_passed:false,restricted_generated_scripts_executed:true,archived_files_served:false,
   screenshots_retained:false,generated_document_requests:allowed,other_requests_denied:denied,
   publication_authority:false,production_mutations:0,cutover_authorized:false},null,2));
 }finally{
  try{await browser?.close();}finally{if(server?.listening){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}fs.rmSync(work,{recursive:true,force:true});}
 }
}
try{await main();}catch(e){const code=String(e?.message||'');console.log(JSON.stringify({status:'HOLD',stage,reason:/^[a-z_]+$/.test(code)?code:'motion_frame_proof_failed',completed:proofResults,production_mutations:0,cutover_authorized:false},null,2));process.exitCode=2;}
