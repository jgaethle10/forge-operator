import fs from 'node:fs';
import path from 'node:path';
const lanes=['affiliate','dropship','print-on-demand','digital'];
const properties=new Set(['partscout','valuescout','playbook-lab','site-rescue','creative-studio','publisher-lab','relay-notes','pet-play','tool-rent-or-buy','auto-fitment']);
const denied={dispatch_authorized:false,publication_authorized:false,spend_authorized:false,checkout_authorized:false};
const actions={affiliate:'research_demand_existing_publisher_and_merchant_eligibility',dropship:'research_demand_supplier_landed_cost_and_returns','print-on-demand':'research_demand_originality_and_customer_funded_quote',digital:'research_demand_buyer_workflow_and_existing_product_reuse'};
export function planNicheBatch(registry,{now=new Date(),perLane=2}={}){
 const tick=Math.floor(now.getTime()/300000);
 if(!Number.isSafeInteger(tick)||tick<0||!Number.isInteger(perLane)||perLane<1||perLane>2)throw Error('invalid_batch_options');
 if(registry?.schema!=='evercraft.microcommerce.niche-seeds.v1'||!Array.isArray(registry.niches)||registry.niches.length>256)throw Error('invalid_niche_registry');
 const ids=new Set();
 for(const n of registry.niches){
  if(!n||!lanes.includes(n.lane)||!(/^[a-z0-9][a-z0-9-]{0,79}$/).test(n.id)||ids.has(n.id)||
     ![n.audience,n.problem,n.offer,n.demand_query].every(s=>typeof s==='string'&&s.trim()&&s.length<=300)||
     n.stage!=='hypothesis'||n.demand_verified!==false||n.merchant_approved!==false||
     n.publication_authorized!==false||n.spend_authorized!==false||n.margin_cents!==null||
     (n.existing_property!==null&&!properties.has(n.existing_property)))throw Error('invalid_niche_seed');
  ids.add(n.id);
 }
 const proposed=lanes.flatMap(lane=>{
  const pool=registry.niches.filter(n=>n.lane===lane);
  const count=Math.min(pool.length,perLane);
  if(!count)return [];
  const start=((tick%pool.length)*perLane)%pool.length;
  return Array.from({length:count},(_,i)=>{
   const n=pool[(start+i)%pool.length];
   return {id:n.id,lane,work_key:'microcommerce:niche:'+n.id,action:actions[lane],
    existing_property:n.existing_property,query:n.demand_query,stage:'research_proposal',
    evidence_required:['dated_demand_observation','competing_offers_or_alternatives','channel_and_rights_review','unit_economics_and_cash_review'],
    demand_verified:false,margin_cents:null,...denied};
  });
 });
 return {schema:'evercraft.microcommerce.niche-batch.v1',status:'research_proposals_only',tick,
   niche_count:ids.size,proposed_count:proposed.length,proposed,
   lane_counts:lanes.map(lane=>({lane,hypotheses:registry.niches.filter(n=>n.lane===lane).length,proposed:proposed.filter(n=>n.lane===lane).length})),
   actual_revenue_cents:null,workers_launched:0,...denied};
}
export function readNicheBatch(root,now=new Date()){
 try{return planNicheBatch(JSON.parse(fs.readFileSync(path.join(root,'systemia/microcommerce/niche-seeds.v1.json'),'utf8')),{now})}
 catch{return {status:'niche_source_held',niche_count:null,proposed_count:0,proposed:[],lane_counts:[],actual_revenue_cents:null,workers_launched:0,...denied}}
}
