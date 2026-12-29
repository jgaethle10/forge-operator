import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
new Function(script);
const prefix=script.slice(0,script.indexOf('function nav()'));
const model=new Function('crypto',prefix+'return {blank,ready,contacted,data,statuses,duplicate};')({randomUUID});
test('proof-first local gate requires evidence and visual, never grants authority',()=>{
 const {blank,ready,data,statuses,contacted}=model;
 let b=blank(); assert.equal(ready(b),false);
 Object.assign(b,{name:'Synthetic shop',evidence:'Public policy',sources:'https://example.com',issue:'Manual request',solution:'Request form',steps:'Build and test',contact:'Test',confidence:'High',message:'Draft',next:'Review'});
 assert.equal(ready(b),false);
 b.visualBefore='Manual request';b.visualAfter='Validated form';assert.equal(ready(b),true);
 data.businesses.push({...blank(),name:b.name});assert.equal(ready(b),false);data.businesses.length=0;
 assert.equal(contacted(b),false);b.contacts.push({kind:'initial'});assert.equal(contacted(b),true);
 assert.match(statuses.ready,/authority pending/);
});
