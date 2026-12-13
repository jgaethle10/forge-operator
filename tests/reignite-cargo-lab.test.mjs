// Test the actual inline script against a small DOM contract; not a browser accessibility test.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html=fs.readFileSync(new URL('../public/reignite/cargo-lab/index.html',import.meta.url),'utf8');
const script=html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert.ok(script);
function setup(){
 const elements={width:{value:'7'},height:{value:'5'},opening:{value:'small'},rotation:{value:'0'},frame:{},cargo:{},result:{},reset:{}};
 for(const e of Object.values(elements)){
  e.attributes={};e.events={};
  e.setAttribute=(key,value)=>{e.attributes[key]=value};
  e.addEventListener=(event,fn)=>{e.events[event]=fn};
  Object.defineProperty(e,'valueAsNumber',{get(){return e.value===''?NaN:Number(e.value)}});
 }
 vm.runInNewContext(script,{document:{getElementById:id=>elements[id]}});
 return elements;
}
test('default example rejects narrow opening',()=>assert.match(setup().result.textContent,/^Does not fit/));
test('wider opening accepts default',()=>{const e=setup();e.opening.value='wide';e.opening.events.input();assert.match(e.result.textContent,/^Fits/)});
test('rotation changes fit at asymmetric opening',()=>{const e=setup();e.opening.value='wide';e.width.value='8';e.height.value='5';e.width.events.input();assert.match(e.result.textContent,/^Fits/);e.rotation.value='90';e.rotation.events.input();assert.match(e.result.textContent,/^Does not fit/)});
test('invalid dimensions suppress the schematic cargo',()=>{const e=setup();for(const v of ['0','13','2.5','']){e.width.value=v;e.width.events.input();assert.equal(e.cargo.attributes.visibility,'hidden');assert.match(e.result.textContent,/Enter whole-number/)}});
test('reset restores original model',()=>{const e=setup();e.width.value='3';e.rotation.value='90';e.opening.value='wide';e.reset.events.click();assert.equal(e.width.value,'7');assert.equal(e.height.value,'5');assert.equal(e.rotation.value,'0');assert.equal(e.opening.value,'small');assert.match(e.result.textContent,/^Does not fit/)});
test('margin enforced independently of cargo outline',()=>{const e=setup();e.width.value='6';e.height.value='5';e.width.events.input();assert.match(e.result.textContent,/^Does not fit/);e.width.value='5';e.width.events.input();assert.match(e.result.textContent,/^Fits/)});
test('source retains learning-only scope and accessible output',()=>{assert.match(html,/not Mini-Guppy measurements/);assert.match(html,/Not a loading, weight-and-balance, structural or flight safety tool/);assert.match(html,/aria-live="polite"/);assert.doesNotMatch(html,/<script\s+src=/i)});
