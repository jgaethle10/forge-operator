import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {FLEET_CANDIDATES} from './cinematic-fleet.mjs';
function inspectCompressedGlb(bytes,decode,candidate){
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const check=(b,m)=>{if(!b)throw Error("asset_hold:"+m)};
 const int=n=>Number.isSafeInteger(n)&&n>=0;
 const ext="EXT_meshopt_compression";
 check(bytes.length>=28&&bytes.length<=10000000&&v.getUint32(0,true)===0x46546c67&&v.getUint32(4,true)===2&&v.getUint32(8,true)===bytes.length,"header");
 const j=v.getUint32(12,true);check(j%4===0&&20+j+8<=bytes.length&&v.getUint32(16,true)===0x4e4f534a,"json_chunk");
 const doc=JSON.parse(decode(bytes.subarray(20,20+j)).trim());
 const bin=v.getUint32(20+j,true);const base=28+j;
 check(bin%4===0&&v.getUint32(24+j,true)===0x004e4942&&base+bin===bytes.length,"bin_chunk");
 check(doc.asset?.version==="2.0"&&Array.isArray(doc.buffers)&&doc.buffers.length===2,"buffer_shape");
 const b=doc.buffers;check(b.every(x=>x.uri===undefined&&int(x.byteLength)&&x.byteLength>0&&x.byteLength<=32000000),"buffer_uri_or_budget");
 check(b[0].byteLength<=bin&&bin-b[0].byteLength<=3,"bin_length");
 check(doc.extensionsRequired?.includes(ext),"meshopt_must_be_required");
 const views=doc.bufferViews;check(Array.isArray(views)&&views.length>0&&views.length<=4096,"views");
 let compressed=0,expanded=0;
 function range(o,length,limit){return int(o)&&int(length)&&length>0&&o<=limit&&length<=limit-o}
 for(const x of views){
   const e=x.extensions?.[ext],offset=x.byteOffset??0;
   check((x.buffer===0||x.buffer===1)&&range(offset,x.byteLength,b[x.buffer].byteLength),"view_range");
   if(x.buffer===1)check(!!e,"unbacked_fallback_view");
   if(!e)continue;
   check(e.buffer===0&&range(e.byteOffset??0,e.byteLength,b[0].byteLength),"compressed_source_range");
   check(int(e.count)&&e.count>0&&int(e.byteStride)&&e.byteStride>0&&e.byteStride<=256&&e.count*e.byteStride===x.byteLength,"decoded_size");
   check(x.byteStride===undefined||x.byteStride===e.byteStride,"stride_mismatch");
   const mode=e.mode,f=e.filter??"NONE";
   check(["ATTRIBUTES","TRIANGLES","INDICES"].includes(mode)&&["NONE","OCTAHEDRAL","QUATERNION","EXPONENTIAL"].includes(f),"codec");
   if(mode==="ATTRIBUTES")check(e.byteStride%4===0,"attribute_stride");
   else check([2,4].includes(e.byteStride)&&f==="NONE"&&(mode!=="TRIANGLES"||e.count%3===0),"index_stride_or_filter");
   if(f==="OCTAHEDRAL")check([4,8].includes(e.byteStride),"oct_stride");
   if(f==="QUATERNION")check(e.byteStride===8,"quat_stride");
   if(f==="EXPONENTIAL")check(e.byteStride%4===0,"exp_stride");
   compressed++;expanded+=x.byteLength;check(expanded<=32000000,"expanded_budget");
 }
 check(compressed>0,"no_compressed_views");
 const images=doc.images??[];check(Array.isArray(images)&&images.length<=16,"image_budget");
 const sig=[0xab,0x4b,0x54,0x58,0x20,0x32,0x30,0xbb,0x0d,0x0a,0x1a,0x0a];
 for(const img of images){
   check(img.uri===undefined&&img.mimeType==="image/ktx2"&&int(img.bufferView),"image_reference");
   const x=views[img.bufferView];check(x?.buffer===0&&!x.extensions?.[ext]&&x.byteLength>=80,"image_view");
   const p=base+(x.byteOffset??0);check(sig.every((n,i)=>bytes[p+i]===n),"ktx2_magic");
   const w=v.getUint32(p+20,true),h=v.getUint32(p+24,true);
   check(w>0&&h>0&&w<=4096&&h<=4096,"texture_dimensions");
 }
 const names=(doc.nodes??[]).map(x=>x.name);
 const missing=candidate.parts.filter(n=>!names.includes(n));
 check(missing.length===0,"rig_inventory");
 return {schema:"evercraft.earthworks.meshopt-fleet-precheck.v1",compressedViews:compressed,declaredExpandedViewBytes:expanded,embeddedKtx2Images:images.length,nodeCount:names.length,meshCount:doc.meshes?.length??0,extensionsRequired:doc.extensionsRequired,containerPrecheckPassed:true,externalResourceUris:false,geometryDecoded:false,textureDecoded:false,rigKinematicsVerified:false,rightsApproved:false,productionImportAuthorized:false};
}
const out=process.argv[2];if(!out)throw Error('new output directory required');
const selected=process.argv[3];
const candidates=selected?FLEET_CANDIDATES.filter(a=>a.id===selected):FLEET_CANDIDATES;
if(!candidates.length)throw Error('unknown fleet candidate');
await mkdir(out,{mode:0o700});
const assets=[];
for(const candidate of candidates){
 const response=await fetch(candidate.url,{redirect:'error',signal:AbortSignal.timeout(90000)});
 if(!response.ok)throw Error('asset download '+candidate.id+' '+response.status);
 const size=Number(response.headers.get('content-length'));if(size>10000000)throw Error('asset budget');
 const chunks=[];let total=0;
 for await(const chunk of response.body){total+=chunk.length;if(total>10000000)throw Error('asset budget');chunks.push(chunk);}
 const bytes=Buffer.concat(chunks),sha256=createHash('sha256').update(bytes).digest('hex');
 const precheck=inspectCompressedGlb(bytes,b=>new TextDecoder('utf-8',{fatal:true}).decode(b),candidate);
 const file=candidate.id+'.glb';
 await writeFile(join(out,file),bytes,{flag:'wx',mode:0o600});
 assets.push({...candidate,file,sha256,bytes:total,precheck});
 console.log('QUARANTINED',candidate.id,sha256,total);
}
const receipt={schema:'evercraft.earthworks.cinematic-fleet-intake.v1',assets,rightsApproved:false,decoded:false,productionImportAuthorized:false};
await writeFile(join(out,'manifest.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx',mode:0o600});
console.log('FLEET_PRECHECK=PASS');
