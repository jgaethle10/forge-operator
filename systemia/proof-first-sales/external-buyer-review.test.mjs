import {test} from 'node:test';
import assert from 'node:assert/strict';
import {selectIndexPointers,externalBuyerReview} from './external-buyer-review.mjs';
test('index links are bounded, source restricted, deduped and never become qualified demand',()=>{
 const i={origin:'https://example.test',prefix:'/news/',lane:'software'};
 const x={href:'https://example.test/news/new-rfp',text:'Request for proposals'};
 const rows=selectIndexPointers(i,[x,x,{...x,href:'https://other.test/news/new-rfp'},{...x,href:x.href+'?q=1'},{href:'https://example.test/news/article',text:'News'}]);
 assert.equal(rows.length,1);assert.equal(rows[0].deadline,null);
});
test('seed review preserves unmatched requests and rolling deadline without fabricated date',async()=>{
 const dates=[];
 const result=await externalBuyerReview({directory:'/unused',now:new Date('2026-11-29T01:00:00Z'),plan:({hits})=>({jobs:[{source_url:hits[0].url}]}),run:async({job,browse})=>{
  await browse({url:job.source_url,actions:[]});
  return {source_url:job.source_url,local_receipt_verified:true,goal_state:'complete',qualified:false,contact_authorized:false,execution_authorized:false,send_performed:false,capture_state:'captured_requires_research',dispatched:true};
 },browse:async()=>({}),readScope:({row})=>{dates.push(row.deadline);return {capture_ref:'fixture',hypotheses:[]}},retainScope:()=>({receipt_ref:'fixture'})});
 assert.equal(result.counts.browser_calls,3);assert.equal(result.counts.unmatched_sources,3);assert.equal(dates[2],null);
 assert.ok(result.rows.every(x=>x.contact_authorized===false));
});
