// Private disposable PNG derivative qualification, not public delivery.
// Exact archive source binding and readback; fixture signer only.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import http from 'node:http';
import {inspectVisualCustody} from './fabric-visual-custody-inventory.mjs';
import {openVisualBrowser} from './fabric-visual-browser-probe.mjs';
import {retainDerivatives,verifyDerivativeRetention} from './fabric-visual-derivative-retention.mjs';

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
 const [archive,digest,binary,parent,expectedManifest]=process.argv.slice(2);
 need(process.getuid()!==0&&Object.keys(os.networkInterfaces()).join(',')==='lo'&&os.networkInterfaces().lo.some(x=>x.address==='127.0.0.1'&&x.internal),'isolated_loopback_required');
 need(process.argv.length===7&&path.isAbsolute(archive||'')&&fs.realpathSync(archive)===archive&&/^[a-f0-9]{64}$/.test(digest||''),'explicit_archive_required');
 need(path.isAbsolute(parent||'')&&fs.realpathSync(parent)===parent&&parent!==archive&&!parent.startsWith(archive+'/')&&!archive.startsWith(parent+'/')&&/^[a-f0-9]{64}$/.test(expectedManifest||''),'explicit_private_retention_required');
 const parentStat=fs.lstatSync(parent);need(parentStat.isDirectory()&&parentStat.uid===process.getuid()&&(parentStat.mode&0o7777)===0o700,'unsafe_retention_parent');
 const manifestPath=path.join(archive,'inventory.json'),st=fs.lstatSync(manifestPath);
 need(st.isFile()&&st.uid===process.getuid()&&st.nlink===1&&!(st.mode&0o077)&&st.size<=2*1024*1024,'unsafe_inventory');
 const raw=fs.readFileSync(manifestPath);need(sha(raw)===digest,'inventory_digest_mismatch');
 const manifest=JSON.parse(raw);need(manifest.schema==='evercraft.visual-preservation-inventory.v1','inventory_schema_invalid');
 const work=fs.mkdtempSync(path.join(os.tmpdir(),'visual-svg-measure-'));
 const results={},entries=[];
 let totalBytes=0;
 const derived=path.join(work,'derivatives');fs.mkdirSync(derived,{mode:0o700});
 try{
  for(const role of ['standalone','managed']){
   const root=path.join(archive,role),expected=manifest[role]?.files;
   need(Array.isArray(expected)&&expected.length===47&&expected.every(e=>Number.isSafeInteger(e.bytes)&&e.bytes>=0)&&expected.reduce((a,e)=>a+e.bytes,0)<=32*1024*1024,'archive_budget_mismatch');
   const verify=()=>{const v=inspectVisualCustody({stateDir:root,origin});need(v.ok&&JSON.stringify(sort(v.files))===JSON.stringify(sort(expected)),'archive_custody_mismatch');};
   verify();
   const svgs=expected.filter(e=>e.path.endsWith('.svg')).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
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
      need(await browser.evaluate("document.getElementById('roundtrip').naturalWidth==="+result.width+"&&document.getElementById('roundtrip').naturalHeight==="+result.height),'png_roundtrip_failed');
      counts.png_image_decoded++;
      need(result.visible===true,'transparent_derivative');
      // Retrieve bounded chunks, keeping CDP messages below its 4 MiB limit.
      const prefix='data:image/png;base64,',len=await browser.evaluate("document.getElementById('roundtrip').src.length");
      need(Number.isSafeInteger(len)&&len>prefix.length&&len<=16*1024*1024,'derivative_budget');
      const chunks=[];
      for(let start=prefix.length;start<len;start+=262144){
       const part=await browser.evaluate("document.getElementById('roundtrip').src.slice("+start+","+(start+262144)+")");
       need(typeof part==='string'&&part.length===Math.min(262144,len-start)&&/^[A-Za-z0-9+/=]+$/.test(part),'invalid_png_encoding');chunks.push(part);
      }
      const encoded=chunks.join(''),png=Buffer.from(encoded,'base64');
      need(png.toString('base64')===encoded&&png.length>=33&&png.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))&&png.toString('ascii',12,16)==='IHDR'&&png.readUInt32BE(16)===result.width&&png.readUInt32BE(20)===result.height,'invalid_png_header');
      totalBytes+=png.length;need(totalBytes<=128*1024*1024,'aggregate_derivative_budget');
      const name=role+'-'+String(i).padStart(2,'0')+'.png',file=path.join(derived,name);
      fs.writeFileSync(file,png,{flag:'wx',mode:0o600});
      const receipt={role,sourcePath:svgs[i].path,sourceSha256:svgs[i].sha256,derivativePath:name,derivativeSha256:sha(png),bytes:png.length,width:result.width,height:result.height};
      need(sha(fs.readFileSync(file))===receipt.derivativeSha256,'derivative_readback_failed');
      entries.push(receipt);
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
  need(all&&entries.length===36,'incomplete_derivative_set');
  const descriptor={schema:'evercraft.visual-private-derivatives.v1',inventorySha256:digest,method:'chromium-svg-image-canvas-png-v1',maxDimension:1600,entries};
  const manifestBytes=Buffer.from(JSON.stringify(descriptor)),manifestDigest=sha(manifestBytes);
  fs.writeFileSync(path.join(derived,'manifest.json'),manifestBytes,{flag:'wx',mode:0o600});
  // Independent fixture key signs the exact manifest digest, not source authority.
  const key=crypto.generateKeyPairSync('ed25519'),scope=Buffer.from(JSON.stringify(['evercraft.visual-derivative-fixture-grant.v1',digest,manifestDigest]));
  const signature=crypto.sign(null,scope,key.privateKey);
  need(crypto.verify(null,scope,key.publicKey,signature),'fixture_signature_failed');
  need(!crypto.verify(null,Buffer.from(JSON.stringify(['evercraft.visual-derivative-fixture-grant.v1',digest,'0'.repeat(64)])),key.publicKey,signature),'altered_manifest_accepted');
  const readback=fs.readFileSync(path.join(derived,'manifest.json'));need(sha(readback)===manifestDigest,'manifest_readback_failed');
  const verifyEntries=()=>{
   for(const e of JSON.parse(readback).entries){
    const data=fs.readFileSync(path.join(derived,e.derivativePath));
    if(data.length!==e.bytes||sha(data)!==e.derivativeSha256)return false;
   }
   return true;
  };
  need(verifyEntries(),'derivative_readback_failed');
  const first=path.join(derived,entries[0].derivativePath),original=fs.readFileSync(first),changed=Buffer.from(original);changed[changed.length-1]^=1;
  fs.writeFileSync(first,changed);need(!verifyEntries(),'altered_derivative_accepted');fs.writeFileSync(first,original);need(verifyEntries(),'restored_derivative_mismatch');
  const sameSource=entries.filter(e=>e.role==='standalone').map(e=>{const other=entries.find(m=>m.role==='managed'&&m.sourcePath===e.sourcePath);return Boolean(other&&other.sourceSha256===e.sourceSha256&&other.derivativeSha256===e.derivativeSha256);});
  need(manifestDigest===expectedManifest,'independent_derivative_manifest_mismatch');
  const retained=retainDerivatives({source:derived,parent,archiveDigest:digest,manifestDigest:expectedManifest});
  console.log(JSON.stringify({schema:'evercraft.visual-private-derivative-retention-proof.v1',status:'PASS',...results,derivatives_verified:entries.length,derivative_bytes:totalBytes,retained,
   manifest_sha256:manifestDigest,matching_source_and_png_pairs:sameSource.filter(Boolean).length,manifest_fixture_signature_verified:true,altered_manifest_denied:true,altered_derivative_denied:true,
   inventory_digest_matched:true,archive_bytes_preserved:true,isolated_loopback_listener_started:true,archived_html_executed:false,
   disposable_derivatives_readback_verified:true,derivatives_retained_after_exit:true,production_signing_verified:false,pixel_fidelity_verified:false,legacy_motion_parity:false,
   publication_authority:false,production_mutations:0,cutover_authorized:false},null,2));
 }finally{fs.rmSync(work,{recursive:true,force:true});}
}
try{if(process.argv[2]==='--verify'&&process.argv.length===6){const receipt=verifyDerivativeRetention(process.argv[3],process.argv[4],process.argv[5]);console.log(JSON.stringify({status:'OFFLINE_DERIVATIVE_READBACK_PASS',...receipt},null,2));}else await main();}catch(e){const reason=String(e?.message||'');console.log(JSON.stringify({status:'HOLD',reason:/^[a-z_]+$/.test(reason)?reason:'svg_measurement_failed',production_mutations:0,cutover_authorized:false}));process.exitCode=2;}
