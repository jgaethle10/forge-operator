import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../../public/apps/earthworks-autonomy/footage-review.html',import.meta.url),'utf8');
const code=html.split('/* CORE START */')[1].split('/* CORE END */')[0];
const {createBrief,briefHtml}=new Function(code+';return {createBrief,briefHtml}')();
const src={name:'<script>x</script>.mp4',sha256:'a'.repeat(64),bytes:100,duration:20,rightsRef:'CC0 source'};
const events=[{kind:'loading',start:4,end:7,note:'<img src=x onerror=alert(1)>'},{kind:'waiting',start:1,end:5,note:'stationary'}];
test('ordered observations, safe HTML and no delivery authority',()=>{
 const b=createBrief(src,events,'<script>x</script>');
 assert.equal(b.observations[0].start,1);
 assert.equal(b.limits.customerDeliveryAuthorized,false);
 assert.ok(!briefHtml(b).includes('<script>'));
 assert.ok(!briefHtml(b).includes('<img src=x'));
});
test('invalid intervals, activities, notes and source rejected',()=>{
 for(const event of [{...events[0],end:21},{...events[0],end:4},{...events[0],kind:'invented'},{...events[0],note:''},{...events[0],start:NaN}])assert.throws(()=>createBrief(src,[event]));
 assert.throws(()=>createBrief({...src,rightsRef:''},events));
 assert.throws(()=>createBrief({...src,sha256:'invalid'},events));
});
