import {renderFixture,locateFixture,visualFixtureProvider} from './sandbox-visual.mjs';
async function runVisualTests(renderFixture,locateFixture,visualFixtureProvider){
 const out=[],eq=(a,b)=>{if(a!==b)throw Error('expected '+b+' got '+a)},t=async(name,f)=>{try{await f();out.push({name,pass:true})}catch(e){out.push({name,pass:false,error:String(e)})}};
 const base={epoch:1,frame:1,opened:false,titleSet:false,scroll:0,finished:false};
 const states=[['open',base],['fill',{...base,opened:true}],['scroll',{...base,opened:true,titleSet:true}],['finish',{...base,opened:true,titleSet:true,scroll:100}]];
 for(const [kind,o] of states){await t('pixel detection '+kind,()=>{const r=locateFixture(renderFixture(o));eq(r.status,'located');eq(r.kind,kind);eq(r.point.x,56);eq(r.point.y,38)});await t('shifted target '+kind,()=>{const r=locateFixture(renderFixture(o,{shiftX:17,shiftY:8,width:240,height:120}));eq(r.kind,kind);eq(r.point.x,73);eq(r.point.y,46)});await t('provider output '+kind,async()=>{const r=await visualFixtureProvider(o,()=>false);eq(r.kind,kind);eq(r.frame,1);eq(Object.keys(r).sort().join(','),'epoch,frame,kind')});}
 await t('completed scene no target',()=>eq(locateFixture(renderFixture({...states[3][1],finished:true})).status,'missing'));
 await t('blank image missing',()=>{const f=renderFixture(base);f.pixels.fill(0);eq(locateFixture(f).status,'missing')});
 await t('truncated pixels invalid',()=>{const f=renderFixture(base);f.pixels=f.pixels.slice(1);eq(locateFixture(f).status,'invalid')});
 await t('invalid dimensions',()=>eq(locateFixture({width:1,height:1,pixels:new Uint8Array(3)}).status,'invalid'));
 await t('duplicate target rejected',()=>{const f=renderFixture(base);for(let y=55;y<75;y++)for(let x=32;x<80;x++)f.pixels.set([36,180,91],(y*f.width+x)*3);eq(locateFixture(f).status,'ambiguous')});
 await t('conflicting target rejected',()=>{const f=renderFixture(base);f.pixels.set([54,131,232],0);eq(locateFixture(f).status,'ambiguous')});
 await t('occlusion rejected',()=>{const f=renderFixture(base);f.pixels.set([18,18,18],(30*f.width+40)*3);eq(locateFixture(f).status,'ambiguous')});
 await t('stray same color rejected',()=>{const f=renderFixture(base);f.pixels.set([36,180,91],0);eq(locateFixture(f).status,'ambiguous')});
 await t('cancel before perception',async()=>eq(await visualFixtureProvider(base,()=>true),null));
 await t('cancel after perception',async()=>{let checks=0;eq(await visualFixtureProvider(base,()=>++checks===2),null)});
 await t('no target provider fail closed',async()=>eq(await visualFixtureProvider({...states[3][1],finished:true},()=>false),null));
 return out;
}
const results=await runVisualTests(renderFixture,locateFixture,visualFixtureProvider);for(const r of results)console.log(r.pass?'PASS':'FAIL',r.name,r.error||'');if(results.some(r=>!r.pass))process.exitCode=1;console.log(JSON.stringify({passed:results.filter(r=>r.pass).length,total:results.length}));
