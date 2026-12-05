import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync(new URL('../examples/field-intelligence/property-tour-demo.html',import.meta.url),'utf8');
function node(tagName='DIV',room){
 const attrs=new Map(),classes=new Set(),events=new Map();
 return {tagName,dataset:{room},style:{},textContent:'',attrs,classes,events,
  setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k),
  classList:{toggle:(k,v)=>v?classes.add(k):classes.delete(k)},
  addEventListener:(k,v)=>events.set(k,v)};
}
test('offline property concept has clear fictional disclosure and no external assets',()=>{
 assert.match(html,/Fictional property/);
 assert.match(html,/not a listed property/);
 assert.doesNotMatch(html,/<(?:script|img)[^>]+src=|<link[^>]+href=/i);
 assert.match(html,/name="viewport"/);
});
test('room buttons, schematic keyboard selection and next-room wrap update both views',()=>{
 const rooms=['living','kitchen','bedroom','entry'];
 const buttons=rooms.map(r=>node('BUTTON',r)),groups=rooms.map(r=>node('g',r));
 const ids=Object.fromEntries([...rooms,'room-name','room-description','next'].map(r=>[r,node()]));
 const document={querySelectorAll:s=>{assert.equal(s,'[data-room]');return [...buttons,...groups]},
 getElementById:id=>ids[id]};
 const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
 vm.runInNewContext(script,{document},{timeout:1000});
 assert.equal(ids['room-name'].textContent,'Living room');
 buttons[1].events.get('click')();
 assert.equal(ids['room-name'].textContent,'Kitchen');
 assert.equal(groups[1].attrs.get('aria-pressed'),'true');
 assert.equal(ids.living.style.display,'none');
 let prevented=false;groups[3].events.get('keydown')({key:'Enter',preventDefault:()=>prevented=true});
 assert.equal(prevented,true);assert.equal(ids['room-name'].textContent,'Entry');
 ids.next.events.get('click')();
 assert.equal(ids['room-name'].textContent,'Living room');
 assert.equal(buttons[0].attrs.get('aria-pressed'),'true');
 assert.equal(ids.entry.style.display,'none');
});
