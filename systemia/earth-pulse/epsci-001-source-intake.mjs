// EPSCI-001 bounded source acquisition. Explicit owner execution only; no scheduler.
import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
export function validateFaults(o){
 if(!o||o.error||o.exceededTransferLimit===true||!Array.isArray(o.features)||o.spatialReference?.wkid!==4326) throw Error('fault_response_unusable');
 const seen=new Set(),counts={mapped_candidate:0,geophysical_excluded:0,review_required:0};
 for(const f of o.features){
  const a=f?.attributes,g=f?.geometry;
  if(!Number.isSafeInteger(a?.OBJECTID)||seen.has(a.OBJECTID)||!Array.isArray(g?.paths)||!g.paths.length)throw Error('fault_feature_invalid');
  seen.add(a.OBJECTID);
  for(const path of g.paths)if(!Array.isArray(path)||path.length<2||path.some(p=>!Array.isArray(p)||!Number.isFinite(p[0])||!Number.isFinite(p[1])||Math.abs(p[0])>180||Math.abs(p[1])>90))throw Error('fault_geometry_invalid');
  const method=a.FAULT_DETECT_MET_DESC;
  if(method==='Geophysical lineament')counts.geophysical_excluded++;
  else if(method==='Mapped trace'&&typeof a.TRACE_SOURCE_CITATION_CD==='string'&&a.TRACE_SOURCE_CITATION_CD.trim()&&a.FAULT_CONFIDENCE!=='Inferred fault trace'&&['Accurate fault trace','Approximate fault trace'].includes(a.FAULT_CONFIDENCE))counts.mapped_candidate++;
  else counts.review_required++;
 }
 return {feature_count:seen.size,counts,independent_labels_verified:false};
}
export function validateCatalog(o){
 if(!o||o.error||o.id!=='5e826622e4b01d5092794b38'||!Array.isArray(o.files))throw Error('catalog_response_unusable');
 return {catalog_id:o.id,listed_assets:o.files.map(f=>({name:typeof f.name==='string'?f.name:null,size:Number.isSafeInteger(f.size)?f.size:null})),observation_bytes_acquired:false};
}
const layer='https://gis.dnr.wa.gov/site1/rest/services/Public_Geology/Earthquakes_and_Faults/MapServer/12';
const params=new URLSearchParams({f:'json',where:'1=1',geometry:'-121.5,45.8,-119.0,47.2',geometryType:'esriGeometryEnvelope',inSR:'4326',outSR:'4326',spatialRel:'esriSpatialRelIntersects',returnGeometry:'true',returnZ:'false',outFields:'OBJECTID,FAULT_NAME,FAULT_SYSTEM,FAULT_DETECT_MET_DESC,FAULT_CONFIDENCE,TRACE_SOURCE_CITATION_CD,MAP_SCALE,TRACE_PEER_REVIEWED',orderByFields:'OBJECTID',resultRecordCount:'2000'});
const sources=[
 {id:'hanford-catalog',url:'https://www.sciencebase.gov/catalog/item/5e826622e4b01d5092794b38?format=json',validate:validateCatalog,kind:'catalog_metadata'},
 {id:'wgs-faults-yakima',url:layer+'/query?'+params,validate:validateFaults,kind:'mapped_fault_features'}
];
async function acquire(s,dir){
 const response=await fetch(s.url,{redirect:'error',signal:AbortSignal.timeout(45000),headers:{Accept:'application/json'}});
 if(!response.ok||!response.body)throw Error('http_'+response.status);
 const reader=response.body.getReader(),chunks=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>32*1024*1024)throw Error('response_too_large');chunks.push(value)}}finally{await reader.cancel().catch(()=>{})}
 const bytes=Buffer.concat(chunks),parsed=JSON.parse(bytes.toString('utf8')),summary=s.validate(parsed);
 const sha256=createHash('sha256').update(bytes).digest('hex'),file=s.id+'-'+sha256+'.json';
 await writeFile(join(dir,file),bytes,{flag:'wx'}).catch(e=>{if(e.code!=='EEXIST')throw e;else throw Error('artifact_exists_use_new_directory')});
 return {source:s.id,kind:s.kind,url:s.url,retrieved_at:new Date().toISOString(),bytes:size,sha256,file,summary,status:'acquired_unreviewed'};
}
export async function run(dir){
 if(!dir)throw Error('explicit_output_directory_required');
 await mkdir(dir,{recursive:false});
 const receipts=[];
 for(const s of sources){try{receipts.push(await acquire(s,dir))}catch(e){receipts.push({source:s.id,url:s.url,status:'held',reason:String(e.message).slice(0,200)})}}
 const report={schema:'evercraft.earth-pulse.epsci001.source-intake.v1',receipts,magnetic_observations_acquired:false,scientific_validation:false,systemia_admission_verified:false,notes:'Fixed exploratory Yakima envelope; no fault precision or independence claims. Catalog files require separate asset review and download.'};
 await writeFile(join(dir,'receipt.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 return report;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{const report=await run(process.argv[2]);console.log(JSON.stringify(report,null,2));if(report.receipts.some(x=>x.status==='held'))process.exitCode=2}catch(e){console.error(e.message);process.exitCode=1}
}
