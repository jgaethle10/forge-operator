import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {selectReply,currentReply,scoutOwnedReplies} from './owned-reply-review.mjs';
import {buildScopedPortfolio} from '../saban/revenue-swarm.mjs';
const now=new Date('2026-11-29T00:00:00Z'),owner='owner@example.test',buyer='buyer@example.test';
const msg=(id,from,to,offset,labels,body='')=>({id,threadId:'thread1',internalDate:String(+now-offset),labelIds:labels,payload:{mimeType:'text/plain',headers:[{name:'From',value:from},{name:'To',value:to}],body:{data:Buffer.from(body).toString('base64url')}}});
const sent=msg('out1',owner,buyer,5000,['SENT']);
const inbound=msg('in1',buyer,owner,1000,['INBOX'],'Can you quote technical SEO for our site?\nOn yesterday wrote:\n> previous pitch');
const thread={id:'thread1',messages:[sent,inbound]};
test('select only newer exact participant reply; answered, multi-recipient and auto hold',()=>{
 assert.equal(selectReply(thread,owner,now).message_id,'in1');
 assert.equal(selectReply({...thread,messages:[inbound,{...sent,internalDate:String(+now-100)}]},owner,now),null);
 const change=h=>({...inbound,payload:{...inbound.payload,headers:[...inbound.payload.headers,h]}});
 assert.equal(selectReply({...thread,messages:[sent,change({name:'Cc',value:'other@example.test'})]},owner,now),null);
 assert.equal(selectReply({...thread,messages:[sent,change({name:'Auto-Submitted',value:'auto-replied'})]},owner,now),null);
 assert.equal(currentReply('Thanks\nOn Tuesday wrote:\n> technical SEO'),'Thanks');
});
const read=p=>JSON.parse(fs.readFileSync(new URL('../../'+p,import.meta.url),'utf8'));
const portfolio=buildScopedPortfolio({catalog:read('public/.well-known/evercraft-machine-catalog.json'),registry:read('registry/catalog.json')});
const painIndex=read('public/.well-known/evercraft-pain-index.json');
test('bounded read-only live-shape fixture yields private scoped request and aggregate only',async()=>{
 let packet;const calls=[];
 const summary=await scoutOwnedReplies({accessToken:'fixture-token-123456',owner,now,portfolio,painIndex,onPrivateReview:r=>{packet=r},fetchImpl:async(u,opt)=>{
  assert.equal(opt.method,'GET');calls.push(u.pathname);
  return Response.json(u.pathname.endsWith('/threads')?{threads:[{id:'thread1'}]}:u.pathname.endsWith('/threads/thread1')?thread:inbound);
 }});
 assert.equal(calls.length,3);assert.equal(summary.counts.explicit_asks,1);assert.equal(summary.counts.scope_matches,1);
 assert.equal(packet.rows[0].hypotheses[0].key,'audit-center-website-audit-machine-v1');
 assert.equal(packet.rows[0].contact_authorized,false);assert.equal(summary.send_authority,false);
 assert.ok(!JSON.stringify(summary).includes(buyer));assert.ok(!JSON.stringify(summary).includes('technical SEO'));
});
test('opt-out wins over pricing and quoted pitch is not buyer demand',async()=>{
 for(const body of ['Unsubscribe. Can you quote technical SEO?','Thanks\nOn Tuesday wrote:\n> Can you quote technical SEO?']){
  let packet;const m=msg('in1',buyer,owner,1000,['INBOX'],body);
  const s=await scoutOwnedReplies({accessToken:'fixture-token-123456',owner,now,portfolio,painIndex,onPrivateReview:r=>{packet=r},fetchImpl:async u=>Response.json(u.pathname.endsWith('/threads')?{threads:[{id:'thread1'}]}:u.pathname.endsWith('/threads/thread1')?{...thread,messages:[sent,m]}:m)});
  assert.equal(s.counts.scope_matches,0);assert.equal(s.counts.explicit_asks,0);assert.equal(packet.rows[0].contact_authorized,false);
 }
});

test('inbound lane admits direct request without prior send, private cursor resumes exact query',async()=>{
 let packet;const calls=[];
 const direct={...thread,messages:[inbound]};
 const args={accessToken:'fixture-token-123456',owner,now,portfolio,painIndex,lane:'inbound',onPrivateReview:r=>{packet=r}};
 const first=await scoutOwnedReplies({...args,fetchImpl:async u=>{
  calls.push(u.searchParams.get('q'));return Response.json(u.pathname.endsWith('/threads')?{threads:[{id:'thread1'}],nextPageToken:'page2'}:u.pathname.endsWith('/threads/thread1')?direct:inbound);
 }});
 assert.equal(first.counts.scope_matches,1);assert.equal(packet.rows[0].outbound_id,null);
 assert.equal(first.continuation_saved,true);assert.ok(!JSON.stringify(first).includes('page2'));
 const cursor=packet.continuation;
 const second=await scoutOwnedReplies({...args,continuation:cursor,fetchImpl:async u=>{assert.equal(u.searchParams.get('pageToken'),'page2');assert.equal(u.searchParams.get('q'),calls[0]);return Response.json({threads:[]});}});
 assert.equal(second.continuation_saved,false);
 assert.equal(selectReply(direct,owner,now),null);
});

test('generic job recommendation is not a buyer request or suppression clue',async()=>{
 let packet;
 const m=msg('in1','alerts@indeed.com',owner,1000,['INBOX'],'Your background could be a match. If interested in applying, apply now.\nJob type: Freelance\nSalary: $20 per hour\nView job: https://example.test/job');
 const s=await scoutOwnedReplies({accessToken:'fixture-token-123456',owner,now,portfolio,painIndex,lane:'inbound',onPrivateReview:r=>{packet=r},fetchImpl:async u=>Response.json(u.pathname.endsWith('/threads')?{threads:[{id:'thread1'}]}:u.pathname.endsWith('/threads/thread1')?{...thread,messages:[m]}:m)});
 assert.equal(s.counts.nonbuyer_notifications,1);assert.equal(s.counts.explicit_asks,0);assert.equal(packet.rows.length,0);
});

test('targeted desk history uses exact private recipients and ignores unrelated threads',async()=>{
 let packet;const q=[];
 const other=msg('in1','other@example.test',owner,1000,['INBOX'],'Can you quote technical SEO for our site?');
 const s=await scoutOwnedReplies({accessToken:'fixture-token-123456',owner,now,portfolio,painIndex,lane:'desk_history',targets:[buyer],onPrivateReview:r=>{packet=r},fetchImpl:async u=>{
 if(u.pathname.endsWith('/threads')){q.push(u.searchParams.get('q'));return Response.json({threads:[{id:'thread1'}]});}
 if(u.pathname.endsWith('/threads/thread1'))return Response.json({...thread,messages:[sent,other]});
 throw Error('unrelated body must not be read');
 }});
 assert.ok(q[0].includes('to:'+buyer));assert.ok(!q[0].includes('subject:'));assert.equal(s.history_counts.targets_with_prior_outbound,1);
 assert.equal(s.counts.body_read,0);assert.equal(packet.rows.length,0);assert.equal(s.send_authority,false);
 assert.ok(!JSON.stringify(s).includes(buyer));assert.equal(packet.target_history[0].outbound_messages_seen,1);
});

test('targeted current reply uses the existing evidence-bound classifier and rejects query punctuation',async()=>{
 let packet;const args={accessToken:'fixture-token-123456',owner,now,portfolio,painIndex,lane:'desk_history',targets:[buyer],onPrivateReview:r=>{packet=r}};
 const s=await scoutOwnedReplies({...args,fetchImpl:async u=>Response.json(u.pathname.endsWith('/threads')?{threads:[{id:'thread1'}]}:u.pathname.endsWith('/threads/thread1')?thread:inbound)});
 assert.equal(s.history_counts.targets_with_current_reply,1);assert.equal(s.counts.scope_matches,1);
 assert.equal(packet.rows[0].contact_authorized,false);assert.equal(packet.rows[0].recipient,buyer);
 await assert.rejects(()=>scoutOwnedReplies({...args,targets:['bad{query}@example.test'],fetchImpl:async()=>{throw Error('no provider request')}}),/gmail_reply_targets_hold/);
});
