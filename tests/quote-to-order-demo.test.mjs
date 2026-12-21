import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const html=readFileSync(new URL('../examples/revenue/quote-to-order-demo.html',import.meta.url),'utf8');
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
// Execute actual embedded JS in a minimal synthetic DOM harness; not browser or mobile QA.
function fixture(){
 const elements=new Map(),out=[];
 function get(id){
  if(!elements.has(id))elements.set(id,{value:'',textContent:'',disabled:false,handlers:{},classList:{toggle(){}},addEventListener(name,fn){this.handlers[name]=fn}});
  return elements.get(id);
 }
 function defaults(){get('product').value='A';get('qty').value='5';get('ref').value='DEMO-ACCOUNT-01';get('delivery').value='quote';}
 defaults();
 const context={document:{getElementById:get,createElement(){return {click(){}}}},Intl,HTMLFormElement:{prototype:{reset:defaults}},Blob:class{constructor(parts){out.push(JSON.parse(parts.join('')))}},URL:{createObjectURL(){return 'blob:synthetic'},revokeObjectURL(){}},setTimeout(fn){fn()}};
 runInNewContext(script,context,{timeout:1000});
 return {get,out,edit(id,value){get(id).value=value;get('quote').handlers.input()},submit(){get('quote').handlers.submit({preventDefault(){}})},export(){get('export').onclick()},reset(){get('reset').onclick()}};
}
test('minimum and invalid quantities remain held',()=>{
 const f=fixture(); f.submit();assert.equal(f.get('export').disabled,true);assert.match(f.get('error').textContent,/minimum not met/);
 for(const qty of ['0','1.5','10001','']){f.edit('qty',qty);f.submit();assert.equal(f.get('export').disabled,true);}
 f.export();assert.equal(f.out.length,0);
});
test('valid requests export review-only integer-cent records, not orders or payment',()=>{
 const f=fixture();f.edit('qty','7');f.submit();assert.equal(f.get('export').disabled,false);f.export();
 assert.equal(f.out[0].subtotal_cents,16800);assert.equal(f.out[0].status,'ready_for_staff_review');
 assert.equal(f.out[0].shipping_status,'quote_pending');assert.equal(f.out[0].payment_created,false);assert.equal(f.out[0].order_created,false);assert.equal(f.out[0].demo,true);
});
test('editing or resetting invalidates prior approval and requires fresh review',()=>{
 const f=fixture();f.edit('qty','7');f.submit();f.edit('delivery','pickup');f.export();assert.equal(f.out.length,0);assert.equal(f.get('export').disabled,true);
 f.submit();f.export();assert.equal(f.out[0].shipping_status,'pickup');f.reset();f.export();assert.equal(f.out.length,1);
 f.edit('qty','7');f.edit('ref',' ');f.submit();assert.equal(f.get('export').disabled,true);
});
