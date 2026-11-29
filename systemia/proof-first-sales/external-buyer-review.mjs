// Source pointers are not verified buyers. Reuse the existing owned browser,
// durable goal store and canonical scope review. No sender or scheduler.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {buildScopedPortfolio} from '../saban/revenue-swarm.mjs';
import {readCapturedScope,retainCapturedScope} from './captured-scope-review.mjs';
import {privateOutput} from '../revenue-desk/owned-draft-review-runner.mjs';
const SCOUT_PIN='ef730bfdbbc84c49e1864068519d835ea77efe86';
const hash=x=>createHash('sha256').update(x).digest('hex');
const seeds=[
 {key:'docomomo-website',url:'https://www.docomomo-us-mn.org/news/docomomo-usmn-announces-formal-request-for-proposals-for-website-overhaul',title:'Docomomo US/MN website migration RFP',lane:'software',deadline:'2026-12-02T05:59:00Z'},
 {key:'iacet-website',url:'https://www.iacet.org/about-iacet/announcements/articles/iacet-issues-request-for-proposals-for-marketing-strategy-and-website-services/',title:'IACET marketing strategy and website services RFP',lane:'software',deadline:'2026-12-21T14:00:00Z'},
 {key:'ihrb-postproduction',url:'https://ihrb.teamtailor.com/jobs/8757907-video-editor-just-stories-practitioner-film-series-request-for-proposals',title:'IHRB JUST Stories film editing RFP',lane:'commercial-media',deadline:null}
];
const indexes=[
 {url:'https://www.ihrb.org/recruitment',origin:'https://ihrb.teamtailor.com',prefix:'/jobs/',lane:'commercial-media'},
 {url:'https://www.docomomo-us-mn.org/news',origin:'https://www.docomomo-us-mn.org',prefix:'/news/',lane:'software'}
];
const pointerCue=/\b(?:request for proposals?|request for quotations?|rfp|rfq|call for proposals|invitation to tender|consultancy opportunity)\b/i;
export function selectIndexPointers(index,links){
 const out=[],seen=new Set(seeds.map(s=>s.url));
 for(const x of (Array.isArray(links)?links.slice(0,150):[])){
  let u;try{u=new URL(x.href)}catch{continue;}
  const label=typeof x.text==='string'?x.text.trim().slice(0,200):'';
  if(u.origin!==index.origin||u.username||u.password||u.search||u.hash||!u.pathname.startsWith(index.prefix)||u.pathname===index.prefix||!pointerCue.test(label+' '+u.pathname.replace(/-/g,' '))||seen.has(u.href))continue;
  seen.add(u.href);out.push({key:'index-'+hash(u.href).slice(0,24),url:u.href,title:label||'Public RFP pointer',lane:index.lane,deadline:null});
 }
 return out.slice(0,3);
}
function validIndex(r,url){
 if(r?.ok!==true||r.engine!=='evercraft-owned-browser-worker-v1'||r.mode!=='public_read_only'||r.requested_url!==url||r.final_url!==url||r.http_status!==200||!Array.isArray(r.actions)||r.actions.length||r.boundaries?.dns_pinned_outbound_proxy!==true||r.boundaries?.private_and_reserved_targets_blocked!==true||r.boundaries?.persisted_cookies!==false)return false;
 const {snapshot,screenshot,ok,evidence_receipt_sha256,...evidence}=r;
 return hash(JSON.stringify(evidence))===evidence_receipt_sha256&&typeof snapshot?.text==='string'&&hash(snapshot.text)===r.text_sha256;
}
export async function externalBuyerReview({directory,mode='seed',plan,run,browse,portfolio,painIndex,now=new Date(),readScope=readCapturedScope,retainScope=retainCapturedScope}={}){
 if(!['seed','discover'].includes(mode)||!Number.isFinite(+now)||![plan,run,browse,readScope,retainScope].every(f=>typeof f==='function'))throw Error('external_review_input_hold');
 let calls=0;const sources=[],rows=[],found=[];
 const flags={review_only:true,coverage_complete:false,contact_authorized:false,execution_authorized:false,payment_verified:false,send_performed:false};
 const read=async req=>{if(calls>=5||!Array.isArray(req.actions)||req.actions.length)throw Error('external_browser_budget');calls++;return browse(req);};
 if(mode==='discover'){
  for(const index of indexes){
   try{
    const r=await read({url:index.url,actions:[],timeout_ms:25000,max_text_chars:40000,include_screenshot:false,include_screenshot_base64:false});
    if(!validIndex(r,index.url))throw Error('index_hold');
    // Link list is a navigation hint, not receipt-bound content. Independent
    // original-page capture is required before any scope review.
    const pointers=selectIndexPointers(index,r.snapshot.links);
    found.push(...pointers);sources.push({url:index.url,state:'observed',pointers:pointers.length,coverage_complete:false});
   }catch{sources.push({url:index.url,state:'held',pointers:0,coverage_complete:false});}
  }
 }else found.push(...seeds);
 const unique=[...new Map(found.map(x=>[x.url,x])).values()];
 for(const x of unique.slice(0,3)){
  if(x.deadline!==null&&Date.parse(x.deadline)<=+now){rows.push({key:x.key,url:x.url,state:'deadline_passed',...flags});continue;}
  const base={key:x.key,url:x.url,title:x.title,lane:x.lane,deadline:x.deadline,deadline_review_required:x.deadline===null,...flags};
  try{
   const job=plan({hits:[{url:x.url,title:x.title+' [observation '+now.toISOString().slice(0,10)+']',lane:x.lane}],now}).jobs[0];
   if(!job||job.source_url!==x.url)throw Error('source_plan_hold');
   const result=await run({directory,job,now:new Date(),browse:async req=>{if(req.url!==x.url)throw Error('source_binding_hold');return read(req);}});
   if(result.local_receipt_verified!==true||result.goal_state!=='complete'||result.source_url!==x.url||result.qualified!==false||result.contact_authorized!==false||result.execution_authorized!==false||result.send_performed!==false||result.capture_state!=='captured_requires_research')throw Error('original_capture_hold');
   const review=readScope({directory,row:{...result,deadline:x.deadline,deadline_review_required:x.deadline===null},portfolio,painIndex,now:new Date()});
   const receipt=retainScope({directory,review});
   rows.push({...base,state:review.hypotheses.length?'scope_review_required':'unmatched_source_review_required',capture_ref:review.capture_ref,receipt_ref:receipt.receipt_ref,hypotheses:review.hypotheses.map(h=>({key:h.key,source:h.source,match_score:h.match_score})),reused:result.dispatched===false});
  }catch{rows.push({...base,state:'source_or_scope_held'});}
 }
 return {schema:'evercraft.systemia.external-buyer-review.v1',observed_at:now.toISOString(),mode,sources,rows,unprocessed_pointers:unique.slice(3),counts:{pointers:unique.length,reviewed:rows.length,scope_matches:rows.filter(x=>x.state==='scope_review_required').length,unmatched_sources:rows.filter(x=>x.state==='unmatched_source_review_required').length,held:rows.filter(x=>x.state==='source_or_scope_held').length,browser_calls:calls},...flags};
}
async function main(){
 const [scout,root,cache,out,mode='seed']=process.argv.slice(2);
 if(![6,7].includes(process.argv.length)||![scout,root,cache,out].every(x=>path.isAbsolute(x)))throw Error('external_review_usage');
 const st=fs.lstatSync(root);if(fs.realpathSync(root)!==root||!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o077))throw Error('private_root_hold');
 const save=privateOutput(out);
 if(execFileSync('git',['-C',scout,'rev-parse','HEAD'],{encoding:'utf8',timeout:5000}).trim()!==SCOUT_PIN)throw Error('scout_pin_hold');
 execFileSync('git',['-C',scout,'diff','--quiet','HEAD','--','systemia'],{timeout:5000});
 const load=p=>import(pathToFileURL(path.join(scout,p)).href);
 const {planPublicDemandResearch}=await load('systemia/revenue-desk/public-demand-intake.mjs');
 const {runPublicDemandGoal}=await load('systemia/revenue-desk/public-demand-durable.mjs');
 const {startNativeBrowserRuntime}=await load('systemia/evercraft-web/browser-worker/native-runtime.mjs');
 const read=p=>JSON.parse(fs.readFileSync(new URL('../../'+p,import.meta.url),'utf8'));
 const portfolio=buildScopedPortfolio({catalog:read('public/.well-known/evercraft-machine-catalog.json'),registry:read('registry/catalog.json')});
 let runtime;
 try{
  const result=await externalBuyerReview({directory:path.join(root,'research'),mode,plan:planPublicDemandResearch,run:runPublicDemandGoal,portfolio,painIndex:read('public/.well-known/evercraft-pain-index.json'),browse:async req=>{
   if(!runtime)runtime=await startNativeBrowserRuntime({sourceDir:path.join(scout,'systemia/evercraft-web/browser-worker'),browsersPath:cache,maxConcurrency:1});
   return runtime.browse(req);
  }});
  save(result);
  console.log(JSON.stringify({schema:result.schema,mode,counts:result.counts,rows:result.rows.map(x=>({key:x.key,state:x.state,deadline_review_required:x.deadline_review_required??false,offer_keys:x.hypotheses?.map(h=>h.key)??[],reused:x.reused??false})),private_review_saved:true,send_authority:false,payment_verified:false,production_modified:false}));
 }finally{if(runtime)await runtime.close();}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{await main();}catch{console.error('EXTERNAL_BUYER_REVIEW_HELD');process.exitCode=1;}
}
