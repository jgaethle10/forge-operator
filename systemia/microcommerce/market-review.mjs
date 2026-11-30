import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
const lanes=['affiliate','dropship','print-on-demand','digital'];
const gates={affiliate:'verify_creator_eligibility_and_exact_sku',dropship:'verify_supplier_channel_rights_landed_cost_and_returns','print-on-demand':'verify_seller_eligibility_quote_and_customer_funded_terms',digital:'verify_offline_delivery_and_approved_merchant_terms'};
const priority={digital:0,'print-on-demand':1,affiliate:2,dropship:3};
const denied={dispatch_authorized:false,publication_authorized:false,spend_authorized:false,live_checkout_authorized:false};
export function buildMarketReview(registry,now=new Date(),digitalSourceHash=null,profitSourceHash=null){
 if(registry?.schema!=='evercraft.microcommerce.market-shortlist.v1'||!Array.isArray(registry.candidates)||registry.candidates.length>100)throw Error('invalid_market_registry');
 const ids=new Set();
 const rows=registry.candidates.map(x=>{
  if(!x||!lanes.includes(x.lane)||!(/^[a-z0-9][a-z0-9-]{0,79}$/).test(x.key)||ids.has(x.key))throw Error('invalid_market_candidate');
  ids.add(x.key);
  const u=new URL(x.url);
  if(u.protocol!=='https:'||u.username||u.password)throw Error('invalid_market_source');
  const age=now.getTime()-Date.parse(x.observed_on);
  if(!Number.isFinite(age)||age<0)throw Error('invalid_market_observation');
  return {id:x.key,lane:x.lane,stage:age>7*86400000?'refresh_required':'research_held',next_action:age>7*86400000?'refresh_public_source_before_review':gates[x.lane],source_url:u.href,observed_on:x.observed_on,account_eligibility:null,actual_margin_cents:null,...denied};
 });
 if(typeof digitalSourceHash==='string'&&/^sha256:[a-f0-9]{64}$/.test(digitalSourceHash)){
  if(ids.has('job-estimate-kit'))throw Error('duplicate_digital_source');
  rows.push({id:'job-estimate-kit',lane:'digital',stage:'source_built_delivery_held',next_action:gates.digital,source_ref:digitalSourceHash,account_eligibility:null,actual_margin_cents:null,...denied});
 }
 if(typeof profitSourceHash==='string'&&/^sha256:[a-f0-9]{64}$/.test(profitSourceHash)){
  if(ids.has('job-profit-check'))throw Error('duplicate_digital_source');
  rows.push({id:'job-profit-check',lane:'digital',stage:'source_built_delivery_held',next_action:gates.digital,source_ref:profitSourceHash,account_eligibility:null,actual_margin_cents:null,...denied});
 }
 rows.sort((a,b)=>priority[a.lane]-priority[b.lane]||a.id.localeCompare(b.id));
 const first=rows[0]??null;
 return {schema:'evercraft.microcommerce.market-review.v1',classification:'source_only_not_marketplace_verification',candidate_count:rows.length,lanes:lanes.map(lane=>({lane,research_candidates:rows.filter(r=>r.lane===lane).length})),candidates:rows,
 next_review:first?{id:first.id,lane:first.lane,action:first.next_action}:null,actual_revenue_cents:null,...denied};
}
export function readMarketReview(root,now=new Date()){
 try {
  const base=path.join(root,'systemia/microcommerce');
  const registry=JSON.parse(fs.readFileSync(path.join(base,'market-shortlist.v1.json'),'utf8'));
  const product=fs.readFileSync(path.join(base,'products/job-estimate-kit.html'));
  const profit=fs.readFileSync(path.join(base,'products/job-profit-check.html'));
  return {status:'source_review',...buildMarketReview(registry,now,'sha256:'+createHash('sha256').update(product).digest('hex'),'sha256:'+createHash('sha256').update(profit).digest('hex'))};
 }catch{return {status:'source_review_held',candidate_count:null,lanes:[],candidates:[],next_review:null,actual_revenue_cents:null,...denied}}
}
