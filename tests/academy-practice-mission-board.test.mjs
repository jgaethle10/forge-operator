import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const html=readFileSync(new URL('../public/apps/evercraft-academy/start.html',import.meta.url),'utf8');
const start=html.indexOf('const practiceMissionCatalog='),end=html.indexOf('</script>',start);
assert.ok(start>=0&&end>start);
function fixture(){
 const nodes=new Map();
 const $=id=>{if(!nodes.has(id))nodes.set(id,{value:'',checked:false,disabled:true,hidden:true,textContent:'',append(){}});return nodes.get(id)};
 const ctx={$,document:{createElement(){return {append(){}}}}};
 runInNewContext(html.slice(start,end),ctx);
 return {$,ctx};
}
test('practice filtering respects interests, device and available time',()=>{
 const {ctx}=fixture(),f=ctx.filterPracticeMissions;
 assert.equal(f('all','phone',15).length,2);
 assert.equal(f('research','phone',15).length,0);
 assert.equal(f('research','phone',30).length,1);
 assert.equal(f('all','computer',60).length,4);
 assert.equal(f('all','phone',60).length,3);
 assert.equal(f('all','phone',999).length,0);
});
test('interest packet cannot grant assignment or compensation authority',()=>{
 const {$}=fixture();
 $('mission-select').value='academy-evidence';
 $('mission-select').onchange();$('mission-preview').onclick();
 assert.equal($('mission-output').hidden,false);
 assert.equal($('mission-download').disabled,true);
 const p=JSON.parse($('mission-output').textContent);
 assert.equal(p.project_reference.issue_or_pr,'1873');
 assert.equal(p.project_reference.relationship,'practice_inspired_not_assignment');
 assert.ok(Object.values(p.authority).every(x=>x===false));
 $('mission-consent').checked=true;$('mission-consent').onchange();
 assert.equal($('mission-download').disabled,false);
 $('mission-note').value='new';$('mission-note').oninput();
 assert.equal($('mission-output').hidden,true);
 assert.equal($('mission-download').disabled,true);
});
test('filter changes clear invalid selection and reset removes local draft',()=>{
 const {$,ctx}=fixture();
 $('mission-select').value='academy-evidence';$('mission-select').onchange();
 $('mission-interest').value='research';$('mission-interest').onchange();
 assert.equal($('mission-select').value,'');
 assert.equal($('mission-preview').disabled,true);
 $('mission-note').value='draft';ctx.missionBoardReset();
 assert.equal($('mission-note').value,'');
 assert.equal($('mission-interest').value,'all');
});
