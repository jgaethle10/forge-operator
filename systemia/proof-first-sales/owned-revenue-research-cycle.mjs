// Owner-operated one-shot research continuation using the existing checkpoint,
// goal executor and native browser. Not a scheduler or production admission.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {readPrivateCheckpoint,projectRevenuePulse} from './kaidance-revenue-pulse.mjs';
import {readCapturedScope,retainCapturedScope} from './captured-scope-review.mjs';
import {advanceRevenueResearch} from './revenue-research-bridge.mjs';
import {buildScopedPortfolio} from '../saban/revenue-swarm.mjs';
const SCOUT_PIN='bc768b3e6f581c40b0e30348dad62079f5835bf4';
const root=fileURLToPath(new URL('../../',import.meta.url));
export function checkpointRefreshDecision(checkpoint,now=new Date(),{requireCurrentRevision=false}={}){
 const stamp=Date.parse(checkpoint?.last_cycle_at);
 const age=+now-stamp;
 if(checkpoint?.schema!=='evercraft.kaidance.discovery-checkpoint.v1'||
    checkpoint.receipt?.schema!=='evercraft.kaidance.discovery-checkpoint-receipt.v1'||
    checkpoint.receipt.observed_at!==checkpoint.last_cycle_at||
    checkpoint.receipt.qualified_count!==0||checkpoint.receipt.send_performed!==false||
    checkpoint.receipt.crm_write_performed!==false||
    !Array.isArray(checkpoint.records)||!Number.isFinite(age)||age<0)
  return {state:'invalid_checkpoint',age_seconds:null};
 return {state:age>=55*60*1000?'refresh_due':requireCurrentRevision&&checkpoint.receipt.collector_revision!==SCOUT_PIN?'collector_revision_refresh_due':'fresh',age_seconds:Math.floor(age/1000)};
}
function privateRoot(dir){
 if(!path.isAbsolute(dir)||path.resolve(dir)!==dir||fs.realpathSync(dir)!==dir)throw Error('unsafe_run_root');
 const st=fs.lstatSync(dir);
 if(!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o077))throw Error('unsafe_run_root');
}
async function main(){
 const [scout,runRoot,cache,option]=process.argv.slice(2);
 if(![5,6].includes(process.argv.length)||(option!==undefined&&option!=='--refresh-evidence')||![scout,runRoot,cache].every(x=>typeof x==='string'&&path.isAbsolute(x)))throw Error('usage');
 privateRoot(runRoot);
 const actual=execFileSync('git',['-C',scout,'rev-parse','HEAD'],{encoding:'utf8',timeout:5000}).trim();
 if(actual!==SCOUT_PIN)throw Error('scout_pin_mismatch');
 execFileSync('git',['-C',scout,'diff','--quiet','HEAD','--','systemia'],{timeout:5000});
 const load=p=>import(pathToFileURL(path.join(scout,p)).href);
 const directory=path.join(runRoot,'discovery');
 let checkpoint=readPrivateCheckpoint(directory);
 const before=checkpointRefreshDecision(checkpoint,new Date(),{requireCurrentRevision:option==='--refresh-evidence'});
 let refresh='not_needed';
 if(before.state==='invalid_checkpoint')throw Error('invalid_checkpoint');
 const legacyEvidence=checkpoint.records.some(c=>c.candidate_ref?.startsWith('ca:')&&c.last_seen_at===checkpoint.last_cycle_at&&c.source_evidence===undefined);
 if(before.state==='refresh_due'||before.state==='collector_revision_refresh_due'||(option==='--refresh-evidence'&&legacyEvidence)){
  const {checkpointCycle}=await load('systemia/revenue-desk/buyer-discovery-checkpoint.mjs');
  const {sourceRegistry}=await load('systemia/revenue-desk/buyer-discovery-cycle.mjs');
  const receipt=await checkpointCycle({directory,collectorRevision:actual,sources:sourceRegistry({samKey:process.env.SAM_API_KEY||process.env.SAM_GOV_API_KEY})});
  refresh=receipt.reused_current_revision===true?'reused_current_revision':'performed';
  checkpoint=readPrivateCheckpoint(directory);
  console.log(JSON.stringify({phase:'source_refresh',refresh,collector_revision:receipt.collector_revision??null,observed_at:receipt.observed_at,
    sources:receipt.sources.map(x=>({source:x.source,state:x.state,records:x.records,candidates:x.candidates})),
    retained_candidates:receipt.retained_candidates,send_performed:false}));
 }
 const read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8'));
 const portfolio=buildScopedPortfolio({catalog:read('public/.well-known/evercraft-machine-catalog.json'),registry:read('registry/catalog.json')});
 const painIndex=read('public/.well-known/evercraft-pain-index.json');
 const now=new Date();
 const pulse=projectRevenuePulse({checkpoint,portfolio,painIndex,now});
 console.log(JSON.stringify({phase:'commercial_projection',refresh,collector_revision:checkpoint.receipt.collector_revision??null,prior_checkpoint_age_seconds:before.age_seconds,summary:pulse.summary}));
 if(!pulse.candidates.length)return;
 const {planPublicDemandResearch}=await load('systemia/revenue-desk/public-demand-intake.mjs');
 const {runPublicDemandGoal}=await load('systemia/revenue-desk/public-demand-durable.mjs');
 const {startNativeBrowserRuntime}=await load('systemia/evercraft-web/browser-worker/native-runtime.mjs');
 let runtime=null;
 try{
  const result=await advanceRevenueResearch({checkpoint,portfolio,painIndex,
   directory:path.join(runRoot,'research'),plan:planPublicDemandResearch,run:runPublicDemandGoal,now,
   browse:async req=>{
    if(!runtime)runtime=await startNativeBrowserRuntime({sourceDir:path.join(scout,'systemia/evercraft-web/browser-worker'),browsersPath:cache,maxConcurrency:1});
    return runtime.browse(req);
   }});
  console.log(JSON.stringify({phase:'research',state:result.state,attempted:result.attempted,captured:result.captured,
   reused:result.reused,held:result.held,browser_calls:result.browser_calls,outcomes:result.rows?.map(r=>r.state)??[],
   outreach_sent:false,payment_verified:false,production_modified:false}));
  const scope={reviewed:0,matched:0,held:0,scope_windows:0,receipts_created:0,receipts_reused:0,offer_keys:[]};
  const keys=new Set();
  for(const row of result.rows||[]){
   if(row.state!=='captured_requires_scope_review')continue;
   try{
    const review=readCapturedScope({directory:path.join(runRoot,'research'),row,portfolio,painIndex});
    const retained=retainCapturedScope({directory:path.join(runRoot,'research'),review});
    scope[retained.created?'receipts_created':'receipts_reused']++;
    scope.reviewed++;
    scope.scope_windows+=review.scope_windows;
    if(review.hypotheses.length)scope.matched++;
    for(const h of review.hypotheses)keys.add(h.key);
   }catch{scope.held++;}
  }
  scope.offer_keys=[...keys].sort();
  console.log(JSON.stringify({phase:'captured_scope',...scope,
   qualified_buyers:0,contact_authorized:false,payment_verified:false,production_modified:false}));
 }finally{if(runtime)await runtime.close();}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{await main();}catch(e){console.error(JSON.stringify({state:'held',reason:['usage','unsafe_run_root','scout_pin_mismatch','invalid_checkpoint'].includes(e?.message)?e.message:'source_or_research_runner_held',production_modified:false}));process.exitCode=1;}
}
