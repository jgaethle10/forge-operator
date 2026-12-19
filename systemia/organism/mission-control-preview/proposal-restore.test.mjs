import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
const script=html.split('<script>')[1].split('</script>')[0];
const model=script.slice(script.indexOf('const api=')+10,script.indexOf(';const seed='));
const api=vm.runInNewContext(model);
const mission={id:'gh:1',source:'https://github.com/jgaethle10/forge-operator/issues/1',lane:'Engineering',priority:'P0',status:'unknown',title:'Synthetic',next:'review',owner:'unreconciled',blocker:'',dependencies:[]};
const seed={schema:'evercraft.mission-control.preview.v1',initiatives:[mission],proposals:[]};
const p={missionId:'gh:1',actor:'test',owner:'reviewer',status:'active',next:'check',blocker:'',evidence:'',outcome:''};
const draft=api.candidate(seed,p);
test('proposal fields are allowlisted and authority stays review-only',()=>{
 const r=api.candidate(seed,{...p,dispatch:true,authority:'live',secret:'discard'});
 assert.equal(r.dispatch,false);assert.equal(r.authority,'review_only');assert.equal(r.secret,undefined);
});
test('saved timestamp survives a valid roundtrip',()=>assert.equal(api.restore({...seed,proposals:[draft]}).proposals[0].createdAt,draft.createdAt));
test('unknown saved fields are discarded',()=>assert.equal(api.restore({...seed,proposals:[{...draft,extra:'discard'}]}).proposals[0].extra,undefined));
for(const [k,v] of [['dispatch',true],['authority','live'],['verification','verified'],['key','forged'],['createdAt','bad'],['missionId','missing'],['next',null],['evidence','https://example.com'],['status','complete']]){
 test('reject saved mutation: '+k,()=>assert.throws(()=>api.restore({...seed,proposals:[{...draft,[k]:v}]})));
}
test('reject duplicate saved drafts',()=>assert.throws(()=>api.restore({...seed,proposals:[draft,draft]})));
test('blocker required',()=>assert.throws(()=>api.candidate(seed,{...p,status:'blocked'})));
test('completion evidence required',()=>assert.throws(()=>api.candidate(seed,{...p,status:'complete'})));
test('reject malformed saved list',()=>assert.throws(()=>api.restore({...seed,proposals:null})));
test('inline script compiles',()=>assert.doesNotThrow(()=>new vm.Script(script)));
