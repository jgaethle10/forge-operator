// Infer review recipients only from existing explicit source references.
// No keyword guessing, grants, new registry, dispatch, or runtime claims.
import {createHash} from 'node:crypto';
const KEY=/^[a-z0-9][a-z0-9-]{0,79}$/;
const FILE=/^[A-Za-z0-9_.@/-]{1,300}$/;
const validFile=p=>typeof p==='string'&&FILE.test(p)&&!p.startsWith('/')&&!p.split('/').some(s=>!s||s==='.'||s==='..');
const id=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
export function mapAdvancementConsumers({review,mesh,registry}={}){
 const result={schema:'evercraft.one-body.consumer-impact.v1',status:'held',
  contribution_key:review?.contribution_key??null,recipients:[],unmapped_paths:[],
  coverage_complete:false,dependency_graph_verified:false,execution_authority:false,live_adoption_verified:false};
 try{
  if(review?.schema!=='evercraft.one-body.advancement-review.v1'||!KEY.test(review.contribution_key)||
     !/^[a-f0-9]{40}$/.test(review.base)||!/^[a-f0-9]{40}$/.test(review.head)||
     !Array.isArray(review.files)||!review.files.length||review.files.length>500||
     !review.files.every(f=>validFile(f?.path))||new Set(review.files.map(f=>f.path)).size!==review.files.length||
     !Array.isArray(review.consumers)||!review.consumers.every(c=>KEY.test(c?.lane)))
   throw Error('review_invalid');
  if(mesh?.schema!=='evercraft.capability-mesh.coverage.v1'||!Array.isArray(mesh.products)||
     mesh.products.length>2000||mesh.summary?.public_product_count!==mesh.products.length||
     registry?.schema!=='evercraft.kaidance.company-lanes.v1'||!Array.isArray(registry.lanes)||registry.lanes.length>500)
   throw Error('source_registry_unavailable');
  const keys=new Set(),lanes=new Map(),products=new Map();
  for(const lane of registry.lanes){
   if(!KEY.test(lane?.lane_key)||keys.has(lane.lane_key))throw Error('lane_invalid');
   keys.add(lane.lane_key);lanes.set(lane.lane_key,lane);
   for(const key of ['source_files','proof_tests','products']){
    if(lane[key]!==undefined&&(!Array.isArray(lane[key])||lane[key].length>2000||
        !lane[key].every(key==='products'?v=>KEY.test(v):validFile)))throw Error('lane_reference_invalid');
   }
  }
  for(const product of mesh.products){
   if(!KEY.test(product?.product_key)||products.has(product.product_key))throw Error('product_invalid');
   products.set(product.product_key,product);
  }
  const paths=new Set(review.files.map(f=>f.path)),mapped=new Set(),recipients=new Map();
  const add=(kind,key,reason,refs=[])=>{
   const k=kind+':'+key;
   if(!recipients.has(k))recipients.set(k,{kind,key,reasons:new Set(),paths:new Set()});
   const row=recipients.get(k);row.reasons.add(reason);
   for(const ref of refs){row.paths.add(ref);mapped.add(ref)}
  };
  // Owner-declared recipients are retained even when not represented in public contracts.
  for(const c of review.consumers)add('lane',c.lane,'owner_declared');
  for(const lane of lanes.values()){
   const refs=[...(lane.source_files||[]),...(lane.proof_tests||[])].filter(p=>paths.has(p));
   if(refs.length)add('lane',lane.lane_key,'registered_source_or_proof_reference',refs);
  }
  for(const product of products.values()){
   const refs=new Set();
   for(const rows of Object.values(product.lane_evidence||{})){
    if(!Array.isArray(rows)||rows.length>2000)throw Error('contract_evidence_invalid');
    // Missing evidence files can still be review dependencies; absence is not adoption.
    for(const row of rows)if(validFile(row?.ref)&&paths.has(row.ref))refs.add(row.ref);
   }
   if(!refs.size)continue;
   add('product',product.product_key,'contract_evidence_reference',[...refs]);
   for(const lane of lanes.values())if((lane.products||[]).includes(product.product_key))
    add('lane',lane.lane_key,'registered_product_membership',[...refs]);
  }
  if(recipients.size>500)throw Error('impact_limit');
  result.recipients=[...recipients.values()].sort((a,b)=>(a.kind+':'+a.key).localeCompare(b.kind+':'+b.key)).map(row=>({
   kind:row.kind,key:row.key,review_key:'impact-'+id([review.contribution_key,review.base,review.head,row.kind,row.key]).slice(0,32),
   reasons:[...row.reasons].sort(),matched_paths:[...row.paths].sort(),
   next_action:'review_changed_contracts_and_record_reuse_or_not_applicable',
   acknowledged:false,dispatch_authorized:false}));
  result.unmapped_paths=[...paths].filter(p=>!mapped.has(p)).sort();
  result.status='explicit_reference_review_ready';
 }catch{result.status='reference_review_held'}
 return result;
}
