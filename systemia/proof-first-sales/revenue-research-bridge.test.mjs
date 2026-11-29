import {test} from 'node:test';
import assert from 'node:assert/strict';
import {advanceRevenueResearch} from './revenue-research-bridge.mjs';
const now=new Date('2026-11-28T23:35:00Z'), ts='2026-11-28T23:29:15Z';
const records=[1,2,3,4].map(i=>({candidate_ref:'uk:'+i,source_url:'https://www.find-tender.service.gov.uk/Notice/12345'+i+'-2026',buyer:'Fixture buyer',title:'Unmatched fixture scope '+i,deadline:'2026-12-03T12:00:00Z',deadline_timezone:null,stage:'research_required',suggested_lane:'software',qualified:false,contact_authorized:false,last_seen_at:ts}));
const checkpoint={schema:'evercraft.kaidance.discovery-checkpoint.v1',last_cycle_at:ts,receipt:{schema:'evercraft.kaidance.discovery-checkpoint-receipt.v1',observed_at:ts,qualified_count:0,send_performed:false,crm_write_performed:false,sources:[{source:'uk',state:'observed',candidates:4}]},records};
const ctx={checkpoint,now,portfolio:{schema:'evercraft.saban.scoped-portfolio-review.v1',review_only:true,candidates:[]},painIndex:{entries:[]},directory:'/private/test'};
test('fresh source jobs execute bounded read-only capture, durable replays advance later candidates',async()=>{
 const done=new Set();let calls=0;
 const plan=({hits})=>({jobs:[{source_url:hits[0].url,title:hits[0].title}]});
 const run=async({job,browse})=>{const fresh=!done.has(job.source_url);if(fresh){await browse({url:job.source_url,actions:[]});done.add(job.source_url);}
  return {dispatched:fresh,local_receipt_verified:true,goal_state:'complete',source_url:job.source_url,qualified:false,contact_authorized:false,execution_authorized:false,send_performed:false,capture_state:'captured_requires_research',goal_key:'fixture',artifact:'/private/fixture'};
 };
 const args={...ctx,plan,run,browse:async()=>{calls++;},limit:2};
 const first=await advanceRevenueResearch(args);assert.equal(first.browser_calls,2);assert.equal(first.captured,2);
 const second=await advanceRevenueResearch(args);assert.equal(second.browser_calls,2);assert.equal(second.reused,2);assert.equal(second.captured,4);
 const third=await advanceRevenueResearch(args);assert.equal(third.browser_calls,0);assert.equal(third.reused,4);
 assert.equal(calls,4);assert.equal(third.outreach_sent,false);
});
test('stale checkpoint never invokes the goal executor',async()=>{
 const result=await advanceRevenueResearch({...ctx,now:new Date('2026-11-29T23:35:00Z'),plan:()=>{throw Error('unexpected')},run:()=>{throw Error('unexpected')},browse:()=>{throw Error('unexpected')}});
 assert.equal(result.state,'source_held');assert.equal(result.browser_calls,0);
});
