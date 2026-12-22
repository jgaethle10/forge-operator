import {createSandbox} from './sandbox-model.mjs';
function runTests(factory) {
 const results=[];
 function t(name,f){try{f();results.push({name,pass:true})}catch(e){results.push({name,pass:false,error:String(e)})}}
 function eq(a,b){if(a!==b)throw Error(JSON.stringify({a,b}));}
 const fresh=()=>{let now=0;const s=factory(()=>now);return {s,advance:n=>now+=n}};
 t('inactive cannot propose',()=>{const {s}=fresh();eq(s.propose(),null)});
 t('inactive cannot commit',()=>{const {s}=fresh();eq(s.commit({}),'inactive')});
 t('start resets state',()=>{const {s}=fresh();s.start();s.commit(s.propose());s.start();eq(s.snapshot().app.opened,false)});
 t('proposal is not action',()=>{const {s}=fresh();s.start();s.propose();eq(s.snapshot().app.opened,false)});
 t('ticket immutable',()=>{const {s}=fresh();s.start();eq(Object.isFrozen(s.propose()),true)});
 t('one outstanding ticket',()=>{const {s}=fresh();s.start();eq(s.propose(),s.propose())});
 t('forged copy denied',()=>{const {s}=fresh();s.start();const p=s.propose();eq(s.commit({...p}),'rejected');eq(s.snapshot().app.opened,false)});
 t('open action',()=>{const {s}=fresh();s.start();eq(s.commit(s.propose()),'applied');eq(s.snapshot().app.opened,true)});
 t('fill action',()=>{const {s}=fresh();s.start();s.commit(s.propose());s.commit(s.propose());eq(s.snapshot().app.title,'Synthetic project')});
 t('scroll action',()=>{const {s}=fresh();s.start();for(let i=0;i<3;i++)s.commit(s.propose());eq(s.snapshot().app.scroll,100)});
 t('whole workflow',()=>{const {s}=fresh();s.start();for(let i=0;i<4;i++)eq(s.commit(s.propose()),'applied');eq(s.snapshot().app.finished,true);eq(s.snapshot().active,false)});
 t('replay rejected',()=>{const {s}=fresh();s.start();const p=s.propose();s.commit(p);eq(s.commit(p),'rejected');eq(s.snapshot().cursor,1)});
 t('stop cancels queued action',()=>{const {s}=fresh();s.start();const p=s.propose();s.stop();eq(s.commit(p),'inactive');eq(s.snapshot().cursor,0)});
 t('takeover cancels queued action',()=>{const {s}=fresh();s.start();const p=s.propose();s.takeover();eq(s.commit(p),'inactive');eq(s.snapshot().cursor,0)});
 t('expiry cancels queued action',()=>{const {s,advance}=fresh();s.start();const p=s.propose();advance(60000);eq(s.commit(p),'inactive');eq(s.snapshot().active,false)});
 t('changed view invalidates ticket',()=>{const {s}=fresh();s.start();const p=s.propose();s.changeView();eq(s.commit(p),'rejected');eq(s.snapshot().app.opened,false)});
 t('new view supports fresh proposal',()=>{const {s}=fresh();s.start();s.propose();s.changeView();eq(s.commit(s.propose()),'applied')});
 t('old session ticket rejected',()=>{const {s}=fresh();s.start();const p=s.propose();s.start();s.propose();eq(s.commit(p),'rejected');eq(s.snapshot().cursor,0)});
 t('snapshot cannot mutate model',()=>{const {s}=fresh();s.start();const snap=s.snapshot();snap.app.finished=true;snap.receipts[0].status='fake';eq(s.snapshot().app.finished,false);eq(s.snapshot().receipts[0].status,'started')});
 t('receipt has no title or payload',()=>{const {s}=fresh();s.start();for(let i=0;i<4;i++)s.commit(s.propose());eq(JSON.stringify(s.snapshot().receipts).includes('Synthetic project'),false)});
 t('no actions after completion',()=>{const {s}=fresh();s.start();for(let i=0;i<4;i++)s.commit(s.propose());eq(s.propose(),null);eq(s.commit({}),'inactive')});
 t('receipt cap',()=>{const {s}=fresh();for(let i=0;i<110;i++)s.stop();eq(s.snapshot().receipts.length,100)});
 return results;
}
const results=runTests(createSandbox); for(const r of results) console.log(r.pass?'PASS':'FAIL',r.name,r.error||''); if(results.some(r=>!r.pass))process.exitCode=1; console.log(JSON.stringify({passed:results.filter(r=>r.pass).length,total:results.length}));
