import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const root=new URL('../public/apps/evercraft-academy/',import.meta.url);
const html=readFileSync(new URL('explorer.html',root),'utf8');
const home=readFileSync(new URL('index.html',root),'utf8');
const data=html.match(/<script id="explorer-data" type="application\/json">([\s\S]*?)<\/script>/)[1];
const code=html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
const questions=JSON.parse(data);
function harness(){
  let focused;
  function element(){
    const listeners={};
    return {textContent:'',value:0,hidden:false,disabled:false,children:[],
      addEventListener(type,fn){listeners[type]=fn;},
      click(){if(!this.disabled)listeners.click?.();},
      focus(){focused=this;},
      replaceChildren(...children){this.children=children;}};
  }
  const nodes=Object.fromEntries(['explorer-data','progress-label','progress','title','story','prompt','choices','feedback','next','restart'].map(k=>[k,element()]));
  nodes['explorer-data'].textContent=data;
  vm.runInNewContext(code,{document:{getElementById:id=>nodes[id],createElement:()=>element()}});
  return {nodes,focused:()=>focused};
}
test('home links to separate Explorer track',()=>assert.match(home,/href="\.\/explorer\.html"/));
test('five fictional challenges with valid answer keys',()=>{
  assert.equal(questions.length,5);
  assert.equal(new Set(questions.map(q=>q.title)).size,5);
  for(const q of questions){assert.equal(q.choices.length,3);assert.ok(Number.isInteger(q.answer)&&q.answer>=0&&q.answer<3);assert.ok(q.explanation);}
});
test('incorrect answers allow retries without advancing progress',()=>{
  const {nodes:n}=harness();
  assert.equal(n.progress.value,0);
  n.choices.children[(questions[0].answer+1)%3].click();
  assert.match(n.feedback.textContent,/Try again/);
  assert.equal(n.progress.value,0);
  assert.equal(n.next.hidden,true);
  assert.ok(n.choices.children.every(b=>!b.disabled));
});
test('correct answers, focus, completion, replay',()=>{
  const {nodes:n,focused}=harness();
  for(let i=0;i<questions.length;i++){
    assert.equal(n.title.textContent,questions[i].title);
    n.choices.children[questions[i].answer].click();
    assert.equal(n.progress.value,i+1);
    assert.equal(n.next.hidden,false);
    assert.equal(focused(),n.next);
    assert.ok(n.choices.children.every(b=>b.disabled));
    n.next.click();
  }
  assert.match(n.title.textContent,/journey complete/);
  assert.equal(n.choices.children.length,0);
  assert.equal(n.restart.hidden,false);
  assert.equal(n.next.hidden,true);
  n.restart.click();
  assert.equal(n.progress.value,0);
  assert.equal(n.title.textContent,questions[0].title);
  assert.equal(n.restart.hidden,true);
});
test('Explorer source has no text entry, network or persistence primitives',()=>{
  assert.doesNotMatch(html,/<(?:input|textarea|form|iframe)\b/i);
  assert.doesNotMatch(code,/\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB|sendBeacon|cookie)\b/);
  assert.doesNotMatch(html,/<script[^>]+\bsrc=/i);
});
