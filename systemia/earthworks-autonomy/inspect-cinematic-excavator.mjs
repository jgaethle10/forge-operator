import {readFileSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
export function inspectGlb(bytes,digest,decode){
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),fail=m=>{throw Error("asset_hold:"+m)};
 if(bytes.length<24||bytes.length>10000000||v.getUint32(0,true)!==0x46546c67||v.getUint32(4,true)!==2||v.getUint32(8,true)!==bytes.length)fail("header");
 let off=12,doc=null,bin=0;
 while(off<bytes.length){if(off+8>bytes.length)fail("chunk_header");const n=v.getUint32(off,true),kind=v.getUint32(off+4,true);if(n%4||off+8+n>bytes.length)fail("chunk_length");
 if(kind===0x4e4f534a&&off===12)doc=JSON.parse(decode(bytes.subarray(off+8,off+8+n)).trim());else if(kind===0x004e4942&&doc&&bin===0)bin=n;else fail("unexpected_chunk");off+=8+n;}
 if(doc?.asset?.version!=="2.0"||!doc.meshes?.length||!doc.nodes?.length||bin<=0)fail("missing_geometry");
 if(doc.buffers?.length!==1||doc.buffers[0].uri!==undefined||!Number.isSafeInteger(doc.buffers[0].byteLength)||doc.buffers[0].byteLength<=0||doc.buffers[0].byteLength>bin||(doc.images??[]).some(x=>x.uri!==undefined))fail("external_or_unbounded_resources");
 const names=doc.nodes.map(x=>x.name??""),missing=["upper_body","boom","stick","bucket","track_L","track_R"].filter(n=>!names.includes(n));
 let triangles=0,primitiveCount=0;
 for(const mesh of doc.meshes)for(const p of mesh.primitives??[]){primitiveCount++;if((p.mode??4)===4){const a=doc.accessors?.[p.indices??p.attributes?.POSITION];if(!Number.isSafeInteger(a?.count)||a.count<3||a.count%3)fail("invalid_triangle_accessor");triangles+=a.count/3;}}
 if(!triangles||triangles>1000000)fail("triangle_budget");
 return {schema:"evercraft.earthworks.asset-intake.v1",source:"https://tevy.dev/models/excavator/v1/lod0.glb",licenseSource:"https://tevy.dev/models/excavator",declaredLicense:"CC0-1.0",sha256:digest,bytes:bytes.length,triangles,primitiveCount,nodes:names,missingDeclaredRigNodes:missing,materials:doc.materials?.length??0,embeddedImages:doc.images?.length??0,containerPrecheckPassed:true,rigNamesPresent:missing.length===0,rigKinematicsVerified:false,rightsApproved:false,productionImportAuthorized:false,reviewRequired:true};
}
const path=process.argv[2];if(!path||statSync(path).size>10000000)throw Error('asset_hold:file_budget');const bytes=readFileSync(path);console.log(JSON.stringify(inspectGlb(bytes,createHash('sha256').update(bytes).digest('hex'),b=>new TextDecoder('utf-8',{fatal:true}).decode(b)),null,2));
