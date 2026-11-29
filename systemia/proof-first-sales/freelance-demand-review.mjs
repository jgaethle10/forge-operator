// Public project-demand lane: monthly HN freelancer board, not job applicants.
// Search index is discovery only; official HN items provide original evidence.
// No identity enrichment, contact extraction, sender, scheduler or CRM writes.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {buildScopedPortfolio} from '../saban/revenue-swarm.mjs';
import {deriveDemandScopeHypotheses} from './demand-portfolio-review.mjs';
import {privateOutput} from '../revenue-desk/owned-draft-review-runner.mjs';
const INDEX='https://hn.algolia.com/api/v1/search_by_date';
const API='https://hacker-news.firebaseio.com/v0/item/';
const TITLE=/^Ask HN: Freelancer\? Seeking freelancer\?(?: \([A-Za-z]+ \d{4}\))?$/i;
const isId=x=>Number.isSafeInteger(x)&&x>0;
const sha=x=>createHash('sha256').update(x).digest('hex');
const strip=s=>String(s??'').replace(/<[^>]*>/g,' ').replace(/&(?:nbsp|amp|quot|apos|lt|gt|#\d+|#x[\da-f]+);/gi,' ').replace(/\s+/g,' ').trim();
const buyer=/^seeking (?:a )?freelancer(?:s)?\b/i;
const seller=/\b(?:seeking work|looking for work|available for work|for hire|unpaid|volunteer only|already hired|position filled|no longer looking|no budget)\b/i;
function recent(t,now,days){return Number.isSafeInteger(t)&&t>0&&t*1000<=+now&&+now-t*1000<=days*86400000;}
export function reviewFreelanceComment(item,{parent,now,portfolio,painIndex}={}){
 if(!isId(item?.id)||item.type!=='comment'||item.parent!==parent||item.deleted===true||item.dead===true||!recent(item.time,now,30)||typeof item.text!=='string'||item.text.length>24000)return {state:'not_current_top_level'};
 const body=strip(item.text);
 if(!buyer.test(body)||seller.test(body)||body.length<45)return {state:'not_buyer_request'};
 const ref='https://news.ycombinator.com/item?id='+item.id;
 const observed_at=new Date(item.time*1000).toISOString();
 const hypotheses=deriveDemandScopeHypotheses({source_kind:'public_hiring',observed_at,evidence_refs:[ref],demand_evidence_ref:ref,demand_text:body.slice(0,8000)},{portfolio,painIndex,now}).filter(h=>h.match_score>=100);
 return {state:hypotheses.length?'scope_review_required':'unmatched_buyer_request_review',source_ref:ref,observed_at,original_html_sha256:sha(item.text),evidence_kind:'official_public_comment_observation',offer_keys:hypotheses.map(h=>h.key),findmypart_priority:hypotheses.some(h=>h.key.startsWith('findmypart-')),original_open_status_verified:false,buyer_qualified:false,contact_authorized:false,payment_verified:false};
}
export async function scoutFreelanceDemand({now=new Date(),fetchFn=fetch,portfolio,painIndex,maxComments=30}={}){
 if(!Number.isFinite(+now)||!Number.isInteger(maxComments)||maxComments<1||maxComments>40)throw Error('freelance_input_hold');
 let requests=0;
 async function get(url){
  if(requests>=maxComments+2)throw Error('freelance_budget_hold');
  requests++;
  const res=await fetchFn(url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(7000)});
  if(!res.ok)throw Error('freelance_http_hold');
  const reader=res.body.getReader(),chunks=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1000000)throw Error('freelance_size_hold');chunks.push(Buffer.from(value));}}finally{await reader.cancel();}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
 }
 const counts={index_hits:0,original_threads_verified:0,comments_listed:0,comments_read:0,nonbuyer_or_ineligible:0,buyer_request_clues:0,scope_matches:0,read_holds:0};
 const rows=[];
 let root=null,state='source_held';
 try{
  const u=new URL(INDEX);
  u.search=new URLSearchParams({query:'Ask HN: Freelancer? Seeking freelancer?',tags:'story',numericFilters:'created_at_i>'+Math.floor((+now-35*86400000)/1000),hitsPerPage:'20',page:'0'});
  const data=await get(u);
  if(!Array.isArray(data.hits)||data.hits.length>20)throw Error('freelance_index_hold');
  counts.index_hits=data.hits.length;
  const hits=data.hits.filter(h=>typeof h.objectID==='string'&&/^\d+$/.test(h.objectID)&&isId(Number(h.objectID))&&TITLE.test(h.title??'')&&recent(h.created_at_i,now,35)).sort((a,b)=>b.created_at_i-a.created_at_i);
  if(!hits.length)state='no_current_thread_pointer';
  else{
   const id=Number(hits[0].objectID);
   const candidate=await get(new URL(API+id+'.json'));
   if(candidate?.id!==id||candidate.type!=='story'||candidate.deleted===true||candidate.dead===true||candidate.url||!TITLE.test(candidate.title??'')||!recent(candidate.time,now,35)||!Array.isArray(candidate.kids)||candidate.kids.length>5000||candidate.kids.some(x=>!isId(x))||new Set(candidate.kids).size!==candidate.kids.length)throw Error('freelance_original_thread_hold');
   root=candidate;counts.original_threads_verified=1;counts.comments_listed=root.kids.length;
   // HN ranks kids. Sample most recently allocated IDs, never nested replies.
   const ids=[...root.kids].sort((a,b)=>b-a).slice(0,maxComments);
   for(let i=0;i<ids.length;i+=4){
    const page=await Promise.all(ids.slice(i,i+4).map(async id=>{
     try{
      const item=await get(new URL(API+id+'.json'));
      if(item?.id!==id)throw Error('freelance_item_identity_hold');
      return reviewFreelanceComment(item,{parent:root.id,now,portfolio,painIndex});
     }catch{return null;}
    }));
    for(const item of page){
     if(!item){counts.read_holds++;continue;}
     counts.comments_read++;
     if(!item.source_ref){counts.nonbuyer_or_ineligible++;continue;}
     rows.push(item);
    }
   }
   state=counts.read_holds?'partial_source_review':'observed';
  }
 }catch{counts.read_holds++;}
 counts.buyer_request_clues=rows.length;counts.scope_matches=rows.filter(x=>x.offer_keys.length).length;
 rows.sort((a,b)=>Number(b.findmypart_priority)-Number(a.findmypart_priority)||Number(!a.offer_keys.length)-Number(!b.offer_keys.length)||b.observed_at.localeCompare(a.observed_at));
 return {schema:'evercraft.systemia.freelance-demand-review.v1',observed_at:now.toISOString(),state,thread_ref:root?'https://news.ycombinator.com/item?id='+root.id:null,counts,requests,comment_sample_truncated:counts.comments_listed>maxComments,rows,coverage_complete:false,review_only:true,contact_authorized:false,send_authority:false,payment_verified:false,production_modified:false};
}
async function main(){
 if(process.argv.length!==3)throw Error('freelance_usage');
 const save=privateOutput(process.argv[2]);
 const read=p=>JSON.parse(fs.readFileSync(new URL('../../'+p,import.meta.url),'utf8'));
 const portfolio=buildScopedPortfolio({catalog:read('public/.well-known/evercraft-machine-catalog.json'),registry:read('registry/catalog.json')});
 const result=await scoutFreelanceDemand({portfolio,painIndex:read('public/.well-known/evercraft-pain-index.json')});
 save(result);
 console.log(JSON.stringify({schema:result.schema,state:result.state,counts:result.counts,requests:result.requests,comment_sample_truncated:result.comment_sample_truncated,offer_keys:[...new Set(result.rows.flatMap(x=>x.offer_keys))],private_review_saved:true,send_authority:false,payment_verified:false,production_modified:false}));
 if(result.state==='source_held')process.exitCode=2;
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)main().catch(()=>{console.error('FREELANCE_DEMAND_REVIEW_HELD');process.exitCode=1;});
