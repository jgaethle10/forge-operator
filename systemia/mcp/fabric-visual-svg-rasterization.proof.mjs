// Actual historical SVG image-mode rasterization measurement, not public delivery.
// No archive HTML execution, no derived files retained, no production trust.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import http from 'node:http';
import {inspectVisualCustody} from './fabric-visual-custody-inventory.mjs';
import {openVisualBrowser} from './fabric-visual-browser-probe.mjs';

const origin='https://fabric.systemiacommandcenters.com/visuals';
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const need=(ok,code)=>{if(!ok)throw Error(code);};
const sort=files=>files.map(({path,bytes,sha256})=>({path,bytes,sha256})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
function exact(root,entry){
 const file=path.join(root,entry.path);
 need(fs.realpathSync(file)===file,'unsafe_archive_file');
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const st=fs.fstatSync(fd);
  need(st.isFile()&&st.uid===process.getuid()&&st.nlink===1&&!(st.mode&0o022)&&st.size===entry.bytes&&st.size<=32*1024*1024,'unsafe_archive_file');
  const raw=Buffer.alloc(st.size);let offset=0;
  while(offset<raw.length){const n=fs.readSync(fd,raw,offset,raw.length-offset,offset);need(n>0,'archive_read_failed');offset+=n;}
  const after=fs.fstatSync(fd);
  need(after.size===st.size&&after.mtimeMs===st.mtimeMs&&after.ctimeMs===st.ctimeMs&&sha(raw)===entry.sha256,'archive_digest_mismatch');
  return raw;
 }finally{fs.closeSync(fd);}
}
async function main(){
 const [archive,digest,binary]=process.argv.slice(2);
 need(process.getuid()!==0&&Object.keys(os.networkInterfaces()).join(',')==='lo'&&os.networkInterfaces().lo.some(x=>x.address==='127.0.0.1'&&x.internal),'isolated_loopback_required');
 need(process.argv.length===5&&path.isAbsolute(archive||'')&&fs.realpathSync(archive)===archive&&/^[a-f0-9]{64}$/.test(digest||''),'explicit_archive_required');
 const manifestPath=path.join(archive,'inventory.json'),st=fs.lstatSync(manifestPath);
 need(st.isFile()&&st.uid===process.getuid()&&st.nlink===1&&!(st.mode&0o077)&&st.size<=2*1024*1024,'unsafe_inventory');
 const raw=fs.readFileSync(manifestPath);need(sha(raw)===digest,'inventory_digest_mismatch');
 const manifest=JSON.parse(raw);need(manifest.schema==='evercraft.visual-preservation-inventory.v1','inventory_schema_invalid');
 const work=fs.mkdtempSync(path.join(os.tmpdir(),'visual-svg-measure-'));
 const results={};
 try{
  for(const role of ['standalone','managed']){
   const root=path.join(archive,role),expected=manifest[role]?.files;
   need(Array.isArray(expected)&&expected.length===47&&expected.every(e=>Number.isSafeInteger(e.bytes)&&e.bytes>=0)&&expected.reduce((a,e)=>a+e.bytes,0)<=32*1024*1024,'archive_budget_mismatch');
   const verify=()=>{const v=inspectVisualCustody({stateDir:root,origin});need(v.ok&&JSON.stringify(sort(v.files))===JSON.stringify(sort(expected)),'archive_custody_mismatch');};
   verify();
   const svgs=expected.filter(e=>e.path.endsWith('.svg'));
   need(svgs.length===18,'unexpected_svg_count');
   let current=null,browser,server,requests=0,denials=0;
   const counts={svg_files:svgs.length,svg_image_decoded:0,canvas_png_encoded:0,png_image_decoded:0,nontransparent_canvas:0,failed_measurements:0};
   try{
    server=http.createServer((req,res)=>{
     const baseHeaders={'cache-control':'no-store','x-content-type-options':'nosniff','cross-origin-resource-policy':'same-origin','referrer-policy':'no-referrer'};
     if(current&&req.method==='GET'&&req.url===current.page){
      const body=Buffer.from('<!doctype html><html><head><meta charset="utf-8"></head><body><img id="source" src="'+current.asset+'" alt=""></body></html>');
      res.writeHead(200,{...baseHeaders,'content-type':'text/html; charset=utf-8','content-length':body.length,'content-security-policy':"default-src 'none'; script-src 'none'; img-src 'self' data:; sandbox allow-same-origin; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"});
      return res.end(body);
     }
     if(current&&req.method==='GET'&&req.url===current.asset&&req.headers['sec-fetch-dest']==='image'){
      requests++;
      res.writeHead(200,{...baseHeaders,'content-type':'image/svg+xml','content-length':current.raw.length,'content-security-policy':"default-src 'none'; script-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox; frame-ancestors 'none'"});
      return res.end(current.raw);
     }
     denials++;res.writeHead(404,{...baseHeaders,'content-length':0});res.end();
    });
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    const base='http://127.0.0.1:'+server.address().port;
    browser=await openVisualBrowser({binary,profile:path.join(work,'browser-'+role)});
    for(let i=0;i<svgs.length;i++){
     current={page:'/preview/'+i,asset:'/image/'+i+'.svg',raw:exact(root,svgs[i])};
     try{
      await browser.navigate(base+current.page);
      await browser.waitFor("document.getElementById('source').complete");
      const decoded=await browser.evaluate("document.getElementById('source').naturalWidth>0&&document.getElementById('source').naturalHeight>0");
      if(!decoded){counts.failed_measurements++;continue;}
      counts.svg_image_decoded++;
      // Harness-only CDP evaluation, never archive script. Bounded canvas.
      const result=await browser.evaluate(`(()=>{
       const i=document.getElementById('source'),scale=Math.min(1,1600/i.naturalWidth,1600/i.naturalHeight);
       const c=document.createElement('canvas');c.width=Math.max(1,Math.round(i.naturalWidth*scale));c.height=Math.max(1,Math.round(i.naturalHeight*scale));
       const x=c.getContext('2d');x.drawImage(i,0,0,c.width,c.height);
       const data=x.getImageData(0,0,c.width,c.height).data;let visible=false;
       for(let j=3;j<data.length;j+=4){if(data[j]!==0){visible=true;break;}}
       const png=c.toDataURL('image/png');
       if(!png.startsWith('data:image/png;base64,iVBORw0KGgo')||png.length>16*1024*1024)return {encoded:false,visible};
       const p=new Image();p.id='roundtrip';document.body.append(p);p.src=png;
       return {encoded:true,visible,width:c.width,height:c.height};
      })()`);
      if(result?.visible)counts.nontransparent_canvas++;
      if(!result?.encoded){counts.failed_measurements++;continue;}
      counts.canvas_png_encoded++;
      await browser.waitFor("document.getElementById('roundtrip').complete");
      if(await browser.evaluate("document.getElementById('roundtrip').naturalWidth==="+result.width+"&&document.getElementById('roundtrip').naturalHeight==="+result.height))counts.png_image_decoded++;
      else counts.failed_measurements++;
     }catch{counts.failed_measurements++;}
     finally{current=null;}
    }
   }finally{
    try{await browser?.close();}finally{if(server?.listening){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}}
   }
   verify();results[role]={...counts,svg_image_http_requests:requests,other_requests_denied:denials};
  }
  need(sha(fs.readFileSync(manifestPath))===digest,'archive_inventory_changed');
  const all=Object.values(results).every(x=>x.svg_files===x.svg_image_decoded&&x.svg_files===x.canvas_png_encoded&&x.svg_files===x.png_image_decoded&&x.svg_files===x.nontransparent_canvas&&x.failed_measurements===0);
  console.log(JSON.stringify({schema:'evercraft.visual-svg-image-rasterization-measurement.v1',status:'MEASURED',...results,all_svg_image_roundtrips_passed:all,
   inventory_digest_matched:true,archive_bytes_preserved:true,isolated_loopback_listener_started:true,archived_html_executed:false,
   derivatives_retained:false,derivative_signing_verified:false,pixel_fidelity_verified:false,legacy_motion_parity:false,
   publication_authority:false,production_mutations:0,cutover_authorized:false},null,2));
 }finally{fs.rmSync(work,{recursive:true,force:true});}
}
try{await main();}catch(e){const reason=String(e?.message||'');console.log(JSON.stringify({status:'HOLD',reason:/^[a-z_]+$/.test(reason)?reason:'svg_measurement_failed',production_mutations:0,cutover_authorized:false}));process.exitCode=2;}
