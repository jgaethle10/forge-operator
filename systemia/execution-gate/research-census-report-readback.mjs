// Readback of a private, already-produced scanner report. This checks bytes,
// structure and accounting, not research truth, input custody or authorization.
import {createHash} from 'node:crypto';
const sha=b=>'sha256:'+createHash('sha256').update(b).digest('hex');
const exact=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const count=x=>Number.isSafeInteger(x)&&x>=0;
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const sensitive=/password|secret|token|credential|api[_-]?key|private[_-]?key|authorization|cookie|email|patient|customer/i;
const rel=p=>typeof p==='string'&&p.length>0&&p.length<=4096&&!p.includes('\\')&&!p.includes('\0')&&p.split('/').every(s=>s&&s!=='.'&&s!=='..'&&!sensitive.test(s));
const key=p=>typeof p==='string'&&p.length<=1648&&/^[A-Za-z0-9_.-]+$/.test(p)&&!sensitive.test(p);
const rootIndex=x=>Number.isSafeInteger(x)&&x>=0&&x<3;
const roots=['/gems','/engineering','/research'];
const fail=()=>({status:'held',reason:'report_readback_unverified',execution_authorized:false,scientific_validation:false,input_manifest_verified:false});
export function verifyCensusReportBytes({bytes,expectedOutputHash}={}){
 try{
  if(!Buffer.isBuffer(bytes)||bytes.length<1||bytes.length>16777216||sha(bytes)!==expectedOutputHash)return fail();
  const r=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(!exact(r,['schema','status','roots','json_examined','unique_json_sha256','metric_candidate_files','archive_candidates_listed','scan_truncated','exclusions','candidates','archives','grand_total','warning'])||
   r.schema!=='evercraft.research-census.discovery.v1'||r.status!=='candidate_inventory_only'||
   JSON.stringify(r.roots)!==JSON.stringify(roots)||r.scan_truncated!==false||r.grand_total!==null||
   typeof r.warning!=='string'||!r.warning.includes('No metric totals certified.'))return fail();
  const nums=[r.json_examined,r.unique_json_sha256,r.metric_candidate_files,r.archive_candidates_listed];
  if(!nums.every(count)||r.json_examined>100000||r.archive_candidates_listed>100000||
   !Array.isArray(r.candidates)||!Array.isArray(r.archives)||
   r.candidates.length!==r.metric_candidate_files||r.archives.length!==r.archive_candidates_listed)return fail();
  // Only clean reports are eligible for this narrow readback. Any unread,
  // malformed, oversized, missing or truncated data must remain held.
  if(!r.exclusions||typeof r.exclusions!=='object'||Array.isArray(r.exclusions)||
   Object.entries(r.exclusions).some(([k,v])=>!['exact_duplicate_files','no_scalar_metric_candidates'].includes(k)||!count(v)))return fail();
  if(r.unique_json_sha256+(r.exclusions.exact_duplicate_files??0)!==r.json_examined||
   r.metric_candidate_files+(r.exclusions.no_scalar_metric_candidates??0)!==r.unique_json_sha256)return fail();
  const digests=new Set(),locations=new Set();
  function location(x){
   if(!rootIndex(x.root_index)||!rel(x.path))throw Error('invalid_location');
   const id=x.root_index+':'+x.path;if(locations.has(id))throw Error('duplicate_location');locations.add(id);
  }
  for(const c of r.candidates){
   if(!exact(c,['root_index','path','sha256','metrics'])||!digest(c.sha256)||digests.has(c.sha256)||
    !Array.isArray(c.metrics)||!c.metrics.length||!c.path.toLowerCase().endsWith('.json'))return fail();
   location(c);digests.add(c.sha256);
   for(const m of c.metrics)if(!exact(m,['field','reported_count'])||!key(m.field)||!count(m.reported_count))return fail();
  }
  for(const a of r.archives){
   if(!exact(a,['root_index','path','bytes'])||!count(a.bytes)||!(/\.(zip|tar\.gz|tgz)$/i.test(a.path)))return fail();
   location(a);
  }
  return {status:'report_structure_verified',output_sha256:expectedOutputHash,output_bytes:bytes.length,
   summary:{json_examined:r.json_examined,unique_json_sha256:r.unique_json_sha256,
    metric_candidate_files:r.metric_candidate_files,archive_candidates_listed:r.archive_candidates_listed,
    exact_duplicate_files:r.exclusions.exact_duplicate_files??0,grand_total:null},
   execution_authorized:false,scientific_validation:false,input_manifest_verified:false};
 }catch{return fail()}
}
