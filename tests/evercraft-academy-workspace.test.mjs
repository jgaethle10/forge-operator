import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const html=readFileSync(new URL('../public/apps/evercraft-academy/start.html',import.meta.url),'utf8');
const script=html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
function harness(store=new Map()){
 const nodes=new Map();
 function el(){return {value:'',textContent:'',hidden:false,disabled:false,children:[],attrs:{},style:{setProperty(){}},append(v){this.children.push(v)},setAttribute(k,v){this.attrs[k]=v}}}
 for(const m of html.matchAll(/id="([^"]+)"/g))nodes.set(m[1],el());
 const root={dataset:{}};
 const get=id=>{assert.ok(nodes.has(id),id);return nodes.get(id)};
 vm.runInNewContext(script,{document:{documentElement:root,getElementById:get,createElement:el},window:{scrollTo(){}},localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},confirm:()=>true});
 return {get,root,store,put(id,v){get(id).value=v;get(id).oninput()}};
}
test('appearance and graphics choices restore independently of lesson',()=>{
 const a=harness(),$=a.get;
 assert.equal(a.root.dataset.world,'focus');
 assert.equal($('world-options').children.length,8);
 $('world-options').children[2].onclick();
 assert.equal(a.root.dataset.world,'arena');
 $('devices').children[0].onclick();
 $('topics').children[4].onclick();
 assert.equal($('mission').textContent,'Explore sports analytics');
 $('observed').value='Fictional metric';
 $('observed').oninput();
 $('world-options').children[3].onclick();
 $('world-quality').value='light';
 $('world-quality').onchange();
 assert.equal($('observed').value,'Fictional metric');
 const b=harness(a.store);
 assert.equal(b.root.dataset.world,'studio');
 assert.equal(b.root.dataset.quality,'light');
 assert.equal(b.get('observed').value,'Fictional metric');
 b.get('change-topic').onclick();
 b.get('topics').children[5].onclick();
 assert.equal(b.get('mission').textContent,'Explore musical engineering');
});
test('AI planning requires no access, and preferences restore or clear',()=>{
 const a=harness(),$=a.get;
 assert.equal($('ai-provider').value,'leiland');
 $('devices').children[2].onclick();
 $('ai-plan').onclick();
 assert.match($('ai-command').textContent,/Get-CimInstance/);
 $('ai-memory').value='large';
 $('ai-memory').onchange();
 assert.equal($('ai-result').hidden,true);
 $('ai-plan').onclick();
 assert.match($('ai-body').textContent,/VRAM/);
 $('ai-provider').value='chatgpt';
 $('ai-provider').onchange();
 assert.match($('ai-note').textContent,/does not automatically/);
 const b=harness(a.store);
 assert.equal(b.get('ai-provider').value,'chatgpt');
 b.get('forget').onclick();
 assert.equal(b.get('ai-provider').value,'leiland');
 assert.equal(a.store.has('evercraft.builder.ai-setup.v1'),false);
 b.get('devices').children[0].onclick();
 b.get('ai-plan').onclick();
 assert.equal(b.get('ai-title').textContent,'Start in your browser');
});
test('research notebook freezes plans, requires evidence, preserves failures and resumes',()=>{
 const a=harness(),$=a.get;
 $('devices').children[2].onclick();
 assert.equal($('research-freeze').disabled,true);
 a.put('research-question','Does the fixture pass?');
 a.put('research-hypothesis','It passes');
 a.put('research-method','Compare fixed baseline and candidate');
 $('research-freeze').onclick();
 assert.equal($('research-question').disabled,true);
 assert.equal($('research-record').disabled,true);
 const b=harness(a.store);
 assert.equal(b.get('research-question').value,'Does the fixture pass?');
 assert.equal(b.get('research-question').disabled,true);
 b.put('research-result','Execution failed');
 b.put('research-outcome','failed');
 b.put('research-next','Investigate input');
 assert.equal(b.get('research-record').disabled,true);
 b.put('research-evidence','fictional-run-001');
 b.get('research-record').onclick();
 const state=()=>JSON.parse(a.store.get('evercraft.builder.research.v1'));
 assert.equal(state().history[0].outcome,'failed');
 assert.equal(state().history[0].verification,'self_reported_not_independently_verified');
 assert.equal(b.get('research-question').value,'Investigate input');
 b.put('research-hypothesis','The input exists');
 b.put('research-method','Check fixture availability');
 b.get('research-freeze').onclick();
 b.get('research-abandon').onclick();
 assert.equal(state().history[1].outcome,'abandoned');
 const c=harness(a.store);
 assert.match(c.get('research-history').textContent,/abandoned/);
 c.get('forget').onclick();
 assert.equal(a.store.has('evercraft.builder.research.v1'),false);
});
test('no external connections, remote execution or credential inputs',()=>{
 assert.doesNotMatch(script,/\b(fetch|WebSocket|XMLHttpRequest|sendBeacon)\s*\(/);
 assert.doesNotMatch(html,/<input[^>]+type="password"/i);
 assert.match(html,/No hardware scan|Nothing has been installed/);
 assert.match(html,/not independently verified/);
});

test('portable research restore preserves frozen plans and rejects forged evidence without replacing existing data',async()=>{
 const a=harness(),$=a.get;
 const stamp='2026-12-02T23:00:00.000Z';
 const plan={id:1,question:'Does the fixture pass?',hypothesis:'It passes',method:'Compare baseline',frozen_at:stamp};
 const snapshot={schema:'evercraft.builder.research.notebook.v1',authority:{dispatch:false,verified:false},active:plan,history:[],draft:{'research-result':'Unfinished observation','research-evidence':'fixture-001'}};
 async function restore(data){
   const source=JSON.stringify(data);
   $('research-import-file').files=[{size:source.length,text:async()=>source}];
   await $('research-import').onclick();
 }
 $('devices').children[2].onclick();
 a.put('research-question','Existing work');
 await restore({...snapshot,authority:{dispatch:true,verified:false}});
 assert.match($('research-import-status').textContent,/rejected/);
 assert.equal($('research-question').value,'Existing work');
 await restore(snapshot);
 assert.match($('research-import-status').textContent,/restored/);
 assert.equal($('research-question').disabled,true);
 assert.equal($('research-question').value,plan.question);
 assert.equal($('research-result').value,'Unfinished observation');
 const before=a.store.get('evercraft.builder.research.v1');
 await restore({...snapshot,active:{...plan,id:2}});
 assert.equal(a.store.get('evercraft.builder.research.v1'),before);
 const forged={...plan,outcome:'supported',result:'Observation',evidence:'fixture',next:'Next',closed_at:stamp,verification:'verified'};
 await restore({...snapshot,active:null,history:[forged]});
 assert.equal(a.store.get('evercraft.builder.research.v1'),before);
 const b=harness(a.store);
 assert.equal(b.get('research-question').disabled,true);
 assert.equal(b.get('research-result').value,'Unfinished observation');
 // Existing v1 exports without a draft remain readable.
 await restore({schema:snapshot.schema,authority:snapshot.authority,active:null,history:[{...forged,verification:'self_reported_not_independently_verified'}]});
 assert.match($('research-history').textContent,/supported/);
 assert.equal($('research-question').disabled,false);
});
