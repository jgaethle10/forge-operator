import {createSandbox} from './sandbox-model.mjs';
import {createPlanner,mockProvider} from './sandbox-planner.mjs';
async function runPlannerTests(createSandbox,createPlanner,mockProvider){
 const results=[];
 const eq=(a,b)=>{if(a!==b)throw Error('expected '+b+' got '+a);};
 const t=async(name,f)=>{try{await f();results.push({name,pass:true})}catch(e){results.push({name,pass:false,error:String(e)})}};
 const fresh=(provider=mockProvider)=>{let now=0;const s=createSandbox(()=>now);s.start();return {s,p:createPlanner({sandbox:s,provider}),advance:n=>now+=n}};
 const deferred=()=>{let release,seen,wasCancelled;const provider=(o,c)=>{seen=o;wasCancelled=c;return new Promise(r=>{release=()=>r({epoch:o.epoch,frame:o.frame,kind:'open'})})};return {provider,release:()=>release(),seen:()=>seen,cancelled:()=>wasCancelled()}};
 await t('mock observes four stages',async()=>{const{s,p}=fresh();for(const kind of ['open','fill','scroll','finish']){const r=await p.step();eq(r.status,'proposed');eq(r.ticket.kind,kind);eq(s.commit(r.ticket),'applied')}eq(s.snapshot().app.finished,true)});
 await t('proposal never applies action',async()=>{const{s,p}=fresh();eq((await p.step()).status,'proposed');eq(s.snapshot().cursor,0)});
 await t('inactive rejected',async()=>{const{s,p}=fresh();s.stop();eq((await p.step()).status,'inactive')});
 await t('already pending denied',async()=>{const{s,p}=fresh();s.propose();eq((await p.step()).status,'pending_exists')});
 await t('concurrent inference denied',async()=>{const d=deferred(),{p}=fresh(d.provider);const a=p.step();eq((await p.step()).status,'busy');d.release();eq((await a).status,'proposed')});
 for(const [name,change,status] of [['stop',s=>s.stop(),'stale'],['takeover',s=>s.takeover(),'stale'],['view change',s=>s.changeView(),'stale'],['session replacement',s=>s.start(),'stale'],['manual proposal',s=>s.propose(),'stale']]){
 await t(name+' during planning',async()=>{const d=deferred(),{s,p}=fresh(d.provider);const a=p.step();change(s);d.release();eq((await a).status,status);eq(s.snapshot().cursor,0)})}
 await t('expiry during planning',async()=>{const d=deferred(),{s,p,advance}=fresh(d.provider);const a=p.step();advance(60000);d.release();eq((await a).status,'stale');eq(s.snapshot().cursor,0)});
 await t('cancellation is cooperative and late reply denied',async()=>{const d=deferred(),{s,p}=fresh(d.provider);const a=p.step();p.cancel();eq(d.cancelled(),true);d.release();eq((await a).status,'cancelled');eq(s.snapshot().pending,null)});
 await t('cancelled reply cannot clear newer busy flag',async()=>{let resolves=[];const{s,p}=fresh(o=>new Promise(r=>resolves.push(()=>r({epoch:o.epoch,frame:o.frame,kind:'open'}))));const a=p.step();p.cancel();const b=p.step();resolves[0]();eq((await a).status,'cancelled');eq((await p.step()).status,'busy');resolves[1]();eq((await b).status,'proposed');eq(s.snapshot().cursor,0)});
 for(const [name,reply] of [['wrong kind',o=>({...o,kind:'shell'})],['wrong frame',o=>({epoch:o.epoch,frame:0,kind:'open'})],['wrong epoch',o=>({epoch:0,frame:o.frame,kind:'open'})],['extra payload',o=>({epoch:o.epoch,frame:o.frame,kind:'open',text:'untrusted'})],['null',()=>null],['array',()=>[]]]){
 await t(name+' rejected',async()=>{const{s,p}=fresh(reply);eq((await p.step()).status,'rejected');eq(s.snapshot().pending,null)})}
 await t('provider failure safe',async()=>{const{s,p}=fresh(()=>{throw Error('private payload')});eq((await p.step()).status,'provider_error');eq(s.snapshot().pending,null)});
 await t('observation contains no title or content',async()=>{let seen;const{s,p}=fresh((o,c)=>{seen=o;return mockProvider(o,c)});s.commit(s.propose());s.commit(s.propose());await p.step();eq(Object.isFrozen(seen),true);eq(Object.keys(seen).sort().join(','),'epoch,finished,frame,opened,scroll,titleSet');eq(JSON.stringify(seen).includes('Synthetic project'),false)});
 await t('stop after planning prevents commit',async()=>{const{s,p}=fresh();const r=await p.step();s.stop();eq(s.commit(r.ticket),'inactive');eq(s.snapshot().cursor,0)});
 return results;
}
const results=await runPlannerTests(createSandbox,createPlanner,mockProvider);for(const r of results)console.log(r.pass?'PASS':'FAIL',r.name,r.error||'');if(results.some(r=>!r.pass))process.exitCode=1;console.log(JSON.stringify({passed:results.filter(r=>r.pass).length,total:results.length}));
