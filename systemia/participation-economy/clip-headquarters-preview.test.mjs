import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const html=readFileSync(new URL("./clip-headquarters-preview.html",import.meta.url),"utf8");
const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
function harness(){
  const elements=new Map(),listeners=new Map(),downloads=[];
  function element(tag){return {tag,children:[],value:"",checked:false,textContent:"",append(...nodes){this.children.push(...nodes)},querySelectorAll(){return this.children.flatMap(n=>n.children??[]).filter(n=>n.tag==="input"&&n.checked)},addEventListener(event,fn){listeners.set(this.id+":"+event,fn)},click(){downloads.push({href:this.href,name:this.download})}}}
  for(const id of ["title","rights","outlets","services","summary","json","feedback","export","reset"]){const e=element("div");e.id=id;elements.set(id,e)}
  const document={getElementById:id=>elements.get(id),createElement:element,createTextNode:x=>x,addEventListener:(event,fn)=>listeners.set(event,fn),querySelectorAll:()=>[elements.get("rights"),...["outlets","services"].flatMap(id=>elements.get(id).children.flatMap(n=>n.children).filter(n=>n.tag==="input"))]};
  const ctx=vm.createContext({document,URL:{createObjectURL:()=> "blob:local-test",revokeObjectURL:()=>{}},Blob});
  vm.runInContext(scripts[0][1],ctx);
  return {elements,listeners,downloads,read:()=>JSON.parse(elements.get("json").textContent)};
}
test("local-only static source and one valid script",()=>{assert.equal(scripts.length,1);assert.doesNotThrow(()=>new vm.Script(scripts[0][1]));assert.doesNotMatch(html,/<script[^>]+src=|fetch\s*\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|<iframe\b|<form\b|WebSocket/);assert.match(html,/Local prototype · not live/);});
test("select owned and independent outlets plus optional service; all remain held",()=>{const h=harness();h.elements.get("title").value="A synthetic story";h.elements.get("rights").checked=true;for(const id of ["outlets","services"]){for(const n of h.elements.get(id).children.flatMap(n=>n.children)){if(["home","youtube","fallen_studios"].includes(n.value))n.checked=true}}h.listeners.get("change")();const d=h.read();assert.equal(d.destinations.length,2);assert.ok(d.destinations.every(x=>x.state==="held"&&!x.published&&!x.permission_verified));assert.equal(d.destinations[1].earnings_policy,"creator_retains_independent_earnings");assert.equal(d.service_interests[0].service,"fallen_studios");assert.equal(d.service_interests[0].charged,false);assert.equal(d.paid_upgrade_required_for_earnings,false);assert.equal(d.payouts_enabled,false);h.listeners.get("export:click")();assert.equal(h.downloads[0].name,"clip-creator-draft.json");h.listeners.get("reset:click")();assert.equal(h.read().destinations.length,0);assert.equal(h.read().service_interests.length,0);});
test("blank draft export blocked",()=>{const h=harness();h.listeners.get("export:click")();assert.equal(h.downloads.length,0);assert.match(h.elements.get("feedback").textContent,/Enter a title/);});
