// Native ESM proof runner and offline archive replay. No network requests or new runtime.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {ingest,evaluate} from './hydra-016-weather-ingest.mjs';
const modules=[
 ['hydra-001a-water-balance.mjs','runProof'],
 ['hydra-001a-validation.mjs','proof'],
 ['hydra-001bc-chemistry.mjs','proof'],
 ['hydra-004-oxygen-energy.mjs','proof'],
 ['hydra-005-flow-reference.mjs','proof'],
 ['hydra-006-coupled-screen.mjs','proof'],
 ['hydra-007-field-mineral.mjs','proof'],
 ['hydra-008-activity-kinetics.mjs','proof'],
 ['hydra-009-charge-speciation.mjs','proof'],
 ['hydra-010-solar-evaporation.mjs','proof'],
 ['hydra-011-condensation.mjs','proof'],
 ['hydra-012-observation-coil.mjs','proof'],
 ['hydra-013-operating-screen.mjs','proof'],
 ['hydra-014-storage-dispatch.mjs','proof'],
 ['hydra-015-robust-mpc.mjs','proof'],
 ['hydra-016-weather-ingest.mjs','proof']
];
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
async function regression(){
 const receipts=[];
 for(const [name,method] of modules){
  const url=new URL(name,import.meta.url),bytes=await readFile(url),mod=await import(url.href),result=mod[method]();
  if(!Array.isArray(result.checks)||!result.checks.length||result.checks.some(c=>c.pass!==true))throw Error('proof failed: '+name);
  receipts.push({name,sha256:digest(bytes),count:result.checks.length,checks:result.checks});
 }
 return {schema:'hydra.regression.v1',node:process.version,modules:receipts,total:receipts.reduce((s,r)=>s+r.count,0),physicalValidation:false,potabilityAuthority:false};
}
async function replay(path,manifestPath){
 const bytes=await readFile(path),manifest=JSON.parse(await readFile(manifestPath,'utf8'));
 if(!manifest||manifest.schema!=='hydra.iem.raw.v1'||typeof manifest.sourceURL!=='string'||!/^https:\/\/mesonet\.agron\.iastate\.edu\/cgi-bin\/request\/asos\.py\?/.test(manifest.sourceURL)||!/^[a-f0-9]{64}$/.test(manifest.sha256)||digest(bytes)!==manifest.sha256||manifest.timezone!=='UTC'||!Number.isFinite(Date.parse(manifest.acquiredUTC)))throw Error('archive manifest or byte digest mismatch');
 const url=new URL(manifest.sourceURL);
 const q=url.searchParams;
 if(q.getAll('station').length!==1||q.get('station')!==manifest.station||q.get('tz')!=='Etc/UTC'||q.get('format')!=='onlycomma'||q.getAll('data').sort().join(',')!=='dwpf,tmpf'||q.get('latlon')!=='no'||q.get('elev')!=='no')throw Error('source query mismatch');
 const packet=ingest(new TextDecoder('utf-8',{fatal:true}).decode(bytes),manifest);
 const results=evaluate(packet,manifest.equipment);
 return {schema:'hydra.weather.replay.v1',manifest,rawByteCount:bytes.length,packet,results,classification:'local file replay; digest verifies bytes, not origin authenticity or instrument quality'};
}
const args=process.argv.slice(2);
try{
 const result=args.length===0?await regression():args.length===3&&args[0]==='replay'?await replay(args[1],args[2]):null;
 if(!result)throw Error('usage: node run-hydra.mjs [replay RAW.csv MANIFEST.json]');
 console.log(JSON.stringify(result,null,2));
}catch(error){console.error(error.message);process.exitCode=1}
