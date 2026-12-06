import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const html=readFileSync(new URL('../public/apps/evercraft-academy/start.html',import.meta.url),'utf8');
const start=html.indexOf('var mentorFeedbackReady=false;'),end=html.indexOf('</script>',start);
assert.ok(start>=0&&end>start);
const script=html.slice(start,end);
function fixture(){
 const nodes=new Map(), storage=new Map();
 const $=id=>{if(!nodes.has(id))nodes.set(id,{value:'',checked:false,disabled:true,hidden:true,textContent:'',append(){}});return nodes.get(id)};
 const e={id:1,question:'Q',frozen_at:'2026-12-01T00:00:00.000Z',closed_at:'2026-12-01T01:00:00.000Z'};
 const research={history:[e],active:null};
 const localStorage={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
 const ctx={$ ,research,document:{createElement(){return {}}},localStorage,confirm:()=>true,clearAssistant(){},clearComparison(){},researchSave(){}};
 ctx.researchRender=()=>runInNewContext('mentorFeedbackRender()',ctx);
 // Reuse a context so the lexical variables in the browser script remain available.
 runInNewContext(script,ctx);
 const ref=ctx.mentorExperimentRef(e);
 $('mentor-feedback-experiment').value=ref;
 $('mentor-feedback-experiment').onchange();
 $('mentor-feedback-template').onclick();
 const p={...JSON.parse($('mentor-feedback-input').value),assessment:'Check baseline',limitations:'Small sample',next_question:'Try again?'};
 function preview(packet=p){$('mentor-feedback-input').value=JSON.stringify(packet);$('mentor-feedback-review').onclick()}
 function save(){ $('mentor-feedback-consent').checked=true;$('mentor-feedback-consent').onchange();$('mentor-feedback-save').onclick()}
 return {$,e,research,storage,ctx,ref,p,preview,save};
}
test('reference mismatch and extra authority fields rejected',()=>{
 const f=fixture();
 assert.equal(f.p.experiment_ref,f.ref);
 f.preview({...f.p,experiment_ref:'other'});
 assert.equal(f.$('mentor-feedback-preview').hidden,true);
 f.preview({...f.p,authority:true});
 assert.equal(f.$('mentor-feedback-preview').hidden,true);
});
test('preview requires consent and edits invalidate approval',()=>{
 const f=fixture();f.preview();
 assert.equal(f.$('mentor-feedback-save').disabled,true);
 f.$('mentor-feedback-consent').checked=true;f.$('mentor-feedback-consent').onchange();
 assert.equal(f.$('mentor-feedback-save').disabled,false);
 f.$('mentor-feedback-input').oninput();
 assert.equal(f.$('mentor-feedback-save').disabled,true);
 assert.equal(f.$('mentor-feedback-consent').checked,false);
});
test('local save, deduplication and reset',()=>{
 const f=fixture();f.preview();f.save();f.preview();f.save();
 const key='evercraft.builder.mentor-feedback.v1';
 assert.equal(JSON.parse(f.storage.get(key)).length,1);
 assert.equal(f.ctx.clearMentorFeedback(),true);
 assert.equal(f.storage.has(key),false);
});
test('follow-up cannot replace frozen plan and remains an editable question',()=>{
 const f=fixture();f.preview();f.save();
 f.$('mentor-feedback-next').value='0';
 f.research.active={};f.$('mentor-feedback-apply').onclick();
 assert.equal(f.$('research-question').value,'');
 f.research.active=null;f.$('mentor-feedback-apply').onclick();
 assert.equal(f.$('research-question').value,'Try again?');
 assert.equal(f.$('research-method').value,'');
 assert.equal(f.e.question,'Q');
});
