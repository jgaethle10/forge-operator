import test from 'node:test';
import assert from 'node:assert/strict';

// Offline experimental contract only. Not imported by Raven or production.
const model='fixture-model';
const bound=50000;
function request(prompt) {
  if(typeof prompt!=='string'||!prompt.trim()||prompt.length>bound) throw Error('prompt_hold');
  return {model,messages:[{role:'user',content:prompt}],stream:false,max_tokens:64};
}
function check(body) {
  if(body?.object!=='chat.completion'||body.model!==model||
     typeof body.id!=='string'||!body.id.trim()||
     !Array.isArray(body.choices)||body.choices.length!==1) throw Error('envelope_hold');
  const c=body.choices[0];
  if(c?.index!==0||c.finish_reason!=='stop'||c.message?.role!=='assistant'||
     c.message.tool_calls!==undefined||c.message.function_call!==undefined||
     typeof c.message.content!=='string'||!c.message.content.trim()||
     c.message.content.length>bound) throw Error('completion_hold');
  return {text:c.message.content,provider_request_id:body.id,model,
    computation_verified:false,hardware_attested:false};
}
const fixture=()=>({object:'chat.completion',id:'fixture-id',model,choices:[
  {index:0,finish_reason:'stop',message:{role:'assistant',content:'synthetic reply'}}
]});
test('single bounded stateless user message',()=>assert.deepEqual(request('synthetic prompt'),
  {model,messages:[{role:'user',content:'synthetic prompt'}],stream:false,max_tokens:64}));
test('reject empty or oversized prompt',()=>{
  for(const x of ['', ' ', null, 'x'.repeat(bound+1)]) assert.throws(()=>request(x),/prompt_hold/);
});
test('completed fixture is not proof of computation or hardware',()=>{
  assert.deepEqual(check(fixture()),{text:'synthetic reply',provider_request_id:'fixture-id',model,
    computation_verified:false,hardware_attested:false});
});
test('reject model, object, or missing receipt identity',()=>{
  for(const patch of [{model:'different'},{object:'other'},{id:''}]) assert.throws(()=>check({...fixture(),...patch}),/envelope_hold/);
});
test('reject incomplete or missing finish state',()=>{
  for(const finish of ['length','tool_calls',null,undefined]){
    const f=fixture();f.choices[0].finish_reason=finish;assert.throws(()=>check(f),/completion_hold/);
  }
});
test('reject multiple or absent choices',()=>{
  const f=fixture();assert.throws(()=>check({...f,choices:[...f.choices,...f.choices]}),/envelope_hold/);
  assert.throws(()=>check({...f,choices:[]}),/envelope_hold/);
});
test('reject empty, oversized or non-text output and tool requests',()=>{
  for(const patch of [{content:''},{content:'x'.repeat(bound+1)},{content:[]},{role:'tool'},{tool_calls:[{}]},{function_call:{}}]){
    const f=fixture();Object.assign(f.choices[0].message,patch);assert.throws(()=>check(f),/completion_hold/);
  }
});
