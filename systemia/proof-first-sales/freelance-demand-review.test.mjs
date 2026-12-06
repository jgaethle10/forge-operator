import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {scoutFreelanceDemand,reviewFreelanceComment} from './freelance-demand-review.mjs';
import {buildScopedPortfolio} from '../saban/revenue-swarm.mjs';
const now=new Date('2026-11-29T10:00:00Z'),time=Math.floor(+now/1000)-86400;
const read=p=>JSON.parse(fs.readFileSync(new URL('../../'+p,import.meta.url),'utf8'));
const portfolio=buildScopedPortfolio({catalog:read('public/.well-known/evercraft-machine-catalog.json'),registry:read('registry/catalog.json')});
const painIndex=read('public/.well-known/evercraft-pain-index.json');
const opts={now,portfolio,painIndex};
const root={id:101,type:'story',title:'Ask HN: Freelancer? Seeking freelancer? (November 2026)',time,kids:[102,103,104,105]};
const comment=(id,text,overrides={})=>({id,type:'comment',parent:101,time,text,...overrides});
test('original official top-level requests map to portfolio; workers and closed requests are not demand',async()=>{
 const items={101:root,102:comment(102,'SEEKING FREELANCER | We need technical SEO for our Shopify shop. Contact private@example.test.'),103:comment(103,'SEEKING WORK | I do technical SEO and website redesign for clients.'),104:comment(104,'SEEKING FREELANCER | We need a discontinued replacement part for our machine.'),105:comment(105,'SEEKING FREELANCER | Website redesign but already hired someone.')};
 const calls=[];
 const r=await scoutFreelanceDemand({...opts,fetchFn:async(u,o)=>{
  assert.equal(o.method,'GET');calls.push(u.href);
  return Response.json(u.hostname==='hn.algolia.com'?{hits:[{objectID:'101',title:root.title,created_at_i:time}]}:items[Number(u.pathname.match(/(\d+)\.json$/)[1])]);
 }});
 assert.equal(r.counts.comments_read,4);assert.equal(r.counts.buyer_request_clues,2);assert.equal(r.counts.scope_matches,2);
 assert.equal(r.rows[0].findmypart_priority,true);assert.equal(r.requests,6);assert.equal(r.coverage_complete,false);assert.ok(!JSON.stringify(r).includes('private@example.test'));
 assert.ok(r.rows.every(x=>!x.contact_authorized&&!x.buyer_qualified));
});
test('index alone, deleted, nested and stale comments cannot become demand',async()=>{
 for(const extra of [{parent:999},{deleted:true},{time:time-31*86400}]){
  assert.equal(reviewFreelanceComment(comment(102,'SEEKING FREELANCER | Need technical SEO for the website.',extra),{...opts,parent:101}).state,'not_current_top_level');
 }
 const r=await scoutFreelanceDemand({...opts,fetchFn:async u=>Response.json(u.hostname==='hn.algolia.com'?{hits:[{objectID:'101',title:root.title,created_at_i:time}]}:{...root,id:999})});
 assert.equal(r.state,'source_held');assert.equal(r.rows.length,0);
});
test('truncation and provider failures are explicit',async()=>{
 const r=await scoutFreelanceDemand({...opts,maxComments:1,fetchFn:async u=>u.hostname==='hn.algolia.com'?Response.json({hits:[{objectID:'101',title:root.title,created_at_i:time}]}):u.pathname.endsWith('/101.json')?Response.json(root):new Response('',{status:503})});
 assert.equal(r.state,'partial_source_review');assert.equal(r.comment_sample_truncated,true);assert.equal(r.counts.read_holds,1);assert.equal(r.requests,3);
});
