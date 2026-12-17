import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fetchOwnedGmailMetadata,savePrivateGmailSnapshot,parseGmailMetadata,collectOwnedGmailArchiveSlice} from './owned-gmail-import.mjs';
const at='2026-11-19T21:12:00-08:00';
const header=(name,value)=>({name,value});
const sent=(id,to)=>({id,threadId:'thread-'+id,labelIds:['SENT'],
 internalDate:String(Date.parse(at)-10000),payload:{headers:[
  header('From','Evercraft <outreach@evercraft.example>'),
  header('To',to),header('Cc','Approvals <approved@example.test>')]}});
const inbound=id=>({id,threadId:'thread-'+id,labelIds:['INBOX'],
 internalDate:String(Date.parse(at)-20000),payload:{headers:[
  header('From','Buyer Person <buyer@example.test>'),header('To','Evercraft <outreach@evercraft.example>')]}});
const token='fixture-token-for-tests-not-a-real-google-key';
test('owned importer reads all pages and only Gmail message metadata, never bodies',async()=>{
 const calls=[];
 const fetchImpl=async(url,opts)=>{
  calls.push({url,method:opts.method,auth:opts.headers.Authorization});
  const u=new URL(url);
  if(u.pathname.endsWith('/messages')){
   return {ok:true,json:async()=>u.searchParams.has('pageToken')?
    {messages:[{id:'b'}]}:{messages:[{id:'a'},{id:'a'}],nextPageToken:'next'}};
  }
  const id=u.pathname.split('/').pop();
  assert.equal(u.searchParams.get('format'),'metadata');
  assert.ok(!u.searchParams.has('format=full'));
  return {ok:true,json:async()=>id==='a'?sent('a','Owner <owner@one.example>'):inbound('b')};
 };
 const result=await fetchOwnedGmailMetadata({accessToken:token,now:at,fetchImpl});
 assert.equal(result.listing_exhausted,true);
 assert.equal(result.messages.length,2);
 assert.equal(result.listing_pages,2);
 assert.equal(result.messages[0].direction,'outbound');
 assert.deepEqual(result.messages[0].to_addresses,['owner@one.example','approved@example.test']);
 assert.equal(result.messages[1].direction,'inbound');
 assert.equal(result.provider_send_performed,false);
 assert.ok(calls.every(x=>x.method==='GET'&&x.auth==='Bearer '+token));
 assert.ok(calls.every(x=>!x.url.includes('/send')));
 assert.ok(!JSON.stringify(result).includes('payload'));
});
test('metadata parser detects bounce and automatic replies without asserting positive buyer reply',()=>{
 const msg=inbound('automated');
 msg.payload.headers.push(header('Auto-Submitted','auto-replied'));
 msg.payload.headers[0]=header('From','mailer-daemon@example.test');
 const r=parseGmailMetadata(msg);
 assert.equal(r.is_auto_reply,true);assert.equal(r.is_bounce,true);
});
test('missing To/Bcc prevents sending-budget inference downstream',()=>{
 const msg=sent('missing','');
 const r=parseGmailMetadata(msg);
 assert.deepEqual(r.to_addresses,['approved@example.test']);
 const bad={...msg,payload:{headers:[header('From','Evercraft <outreach@evercraft.example>')]}};
 assert.deepEqual(parseGmailMetadata(bad).to_addresses,[]);
});
test('pagination cap, failed Gmail auth and rate limit stop without partial proof',async()=>{
 const page=async()=>({ok:true,json:async()=>({messages:[{id:'a'}],nextPageToken:'another'})});
 await assert.rejects(fetchOwnedGmailMetadata({accessToken:token,now:at,maxPages:1,fetchImpl:page}),/page_limit_incomplete/);
 for(const [status,pattern] of [[401,/authorization_or_scope/],[429,/rate_limited/]]){
  await assert.rejects(fetchOwnedGmailMetadata({accessToken:token,now:at,maxRetries:0,fetchImpl:async()=>({ok:false,status})}),pattern);
 }
});
test('mode-0600 private snapshots persist without overwriting',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-gmail-ingest-'));
 try{
  const outFile=path.join(root,'gmail.json');
  const result=savePrivateGmailSnapshot({snapshot:{messages:[]},outFile});
  assert.equal(result.read_only,true);
  assert.equal(fs.statSync(outFile).mode&0o077,0);
  assert.throws(()=>savePrivateGmailSnapshot({snapshot:{messages:[]},outFile}),/EEXIST/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('detached failure notice preserves explicit failed recipient separately from To',()=>{
 const msg=inbound('detached-bounce');
 msg.payload.headers[0]=header('From','mailer-daemon@example.test');
 msg.payload.headers.push(header('X-Failed-Recipients','Orders@buyer.example'));
 const r=parseGmailMetadata(msg);
 assert.equal(r.is_bounce,true);
 assert.deepEqual(r.failed_recipient_addresses,['orders@buyer.example']);
 assert.deepEqual(r.to_addresses,['outreach@evercraft.example']);
});

const failure=(status,reason,retryAfter)=>({ok:false,status,headers:{get:()=>retryAfter??null},json:async()=>({error:{errors:[{reason}]}})});
test('full history explicitly includes spam/trash and reports bounded aggregate progress',async()=>{
 const progress=[],waits=[];
 const fetchImpl=async url=>{
  const u=new URL(url);
  if(u.pathname.endsWith('/messages')){
   assert.equal(u.searchParams.get('includeSpamTrash'),'true');
   assert.equal(u.searchParams.get('q'),'in:anywhere -in:drafts');
   return {ok:true,json:async()=>({messages:[{id:'a'}]})};
  }
  return {ok:true,json:async()=>inbound('a')};
 };
 const r=await fetchOwnedGmailMetadata({accessToken:token,now:at,lookbackHours:null,fetchImpl,sleep:async ms=>waits.push(ms),onProgress:p=>progress.push(p)});
 assert.equal(r.full_history_confirmed,true);
 assert.deepEqual(progress,[{stage:'listing',pages:1,distinct_ids:1,listing_exhausted:true},{stage:'metadata',completed:1,total:1}]);
 assert.ok(waits.length>0);assert.ok(!JSON.stringify(progress).includes('buyer@'));
});
test('explicit rate-limited 403 recovers with bounded backoff and stage-only progress',async()=>{
 const progress=[],waits=[];let calls=0;
 const fetchImpl=async url=>{
  if(new URL(url).pathname.endsWith('/messages')){
   if(++calls===1)return failure(403,'userRateLimitExceeded','2');
   return {ok:true,json:async()=>({messages:[{id:'a'}]})};
  }
  return {ok:true,json:async()=>inbound('a')};
 };
 const r=await fetchOwnedGmailMetadata({accessToken:token,now:at,fetchImpl,sleep:async ms=>waits.push(ms),onProgress:p=>progress.push(p)});
 assert.equal(r.messages.length,1);assert.equal(calls,2);assert.deepEqual(waits,[2000]);
 assert.deepEqual(progress[0],{stage:'retry',request_stage:'list',http_status:403,attempt:1,wait_ms:2000});
});
test('auth and daily quota failures do not retry; metadata failure is distinct from list failure',async()=>{
 for(const [status,reason] of [[401,'authError'],[403,'insufficientPermissions'],[403,'dailyLimitExceeded'],[403,'domainPolicy']]){
  let calls=0;
  await assert.rejects(fetchOwnedGmailMetadata({accessToken:token,now:at,fetchImpl:async()=>{calls++;return failure(status,reason)},sleep:async()=>assert.fail('must not retry')}),/gmail_list_authorization_or_scope_hold/);
  assert.equal(calls,1);
 }
 await assert.rejects(fetchOwnedGmailMetadata({accessToken:token,now:at,fetchImpl:async url=>new URL(url).pathname.endsWith('/messages')?{ok:true,json:async()=>({messages:[{id:'a'}]})}:failure(403,'insufficientPermissions')}),/gmail_metadata_authorization_or_scope_hold/);
});
test('long retry-after and exhausted retries hold instead of claiming partial history',async()=>{
 let calls=0;
 await assert.rejects(fetchOwnedGmailMetadata({accessToken:token,now:at,fetchImpl:async()=>{calls++;return failure(429,'userRateLimitExceeded','120')},sleep:async()=>assert.fail('long provider delay must hold')}),/gmail_list_rate_limited_hold/);
 assert.equal(calls,1);calls=0;const waits=[];
 await assert.rejects(fetchOwnedGmailMetadata({accessToken:token,now:at,fetchImpl:async()=>{calls++;return failure(403,'rateLimitExceeded')},sleep:async ms=>waits.push(ms)}),/gmail_list_rate_limited_hold/);
 assert.equal(calls,3);assert.deepEqual(waits,[1000,2000]);
});
test('metadata identity mismatch or newly drafted message does not count as complete',async()=>{
 for(const msg of [inbound('different'),{...inbound('a'),labelIds:['DRAFT']}]){
  await assert.rejects(fetchOwnedGmailMetadata({accessToken:token,now:at,fetchImpl:async url=>new URL(url).pathname.endsWith('/messages')?{ok:true,json:async()=>({messages:[{id:'a'}]})}:{ok:true,json:async()=>msg}}),/gmail_metadata_identity_or_draft_hold/);
 }
});

test('archive slices resume saved listing and metadata without re-reading prior pages or IDs',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-gmail-archive-')),calls=[];
 try{
  const fetchImpl=async url=>{
   const u=new URL(url);
   if(u.pathname.endsWith('/messages')){
    assert.equal(u.searchParams.get('q'),'in:anywhere -in:drafts in:sent');
    const next=u.searchParams.get('pageToken');calls.push(next||'first');
    return {ok:true,json:async()=>next?{messages:[{id:'b'}]}:{messages:[{id:'a'}],nextPageToken:'next'}};
   }
   const id=u.pathname.split('/').pop();calls.push(id);
   return {ok:true,json:async()=>sent(id,'buyer@example.test')};
  };
  const args={accessToken:token,checkpointDir:root,mailboxBindingRef:'a'.repeat(64),fetchImpl,sleep:async()=>{},maxRequests:1};
  for(let i=0;i<3;i++)assert.equal((await collectOwnedGmailArchiveSlice(args)).state,'checkpoint_saved');
  const r=await collectOwnedGmailArchiveSlice(args);
  assert.equal(r.state,'listed_archive_collected');assert.equal(r.metadata_saved,2);
  assert.equal(r.full_history_confirmed,false);assert.equal(r.coverage_verified,false);assert.equal(r.send_authority,false);
  assert.deepEqual(calls,['first','next','a','b']);
  assert.equal((await collectOwnedGmailArchiveSlice(args)).requests_this_slice,0);
  for(const f of ['listing.json','metadata.jsonl'])assert.equal(fs.statSync(path.join(root,f)).mode&0o077,0);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
test('archive retains successful rows at provider hold and rejects mismatched mailbox or scope',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-gmail-archive-'));
 try{
  const args={accessToken:token,checkpointDir:root,mailboxBindingRef:'a'.repeat(64),sleep:async()=>{},maxRequests:10};
  const fetchImpl=async url=>{
   const u=new URL(url);
   if(u.pathname.endsWith('/messages'))return {ok:true,json:async()=>({messages:[{id:'a'},{id:'b'}]})};
   return u.pathname.endsWith('/a')?{ok:true,json:async()=>sent('a','buyer@example.test')}:failure(403,'userRateLimitExceeded');
  };
  const r=await collectOwnedGmailArchiveSlice({...args,fetchImpl});
  assert.equal(r.state,'held');assert.equal(r.reason,'gmail_metadata_rate_limited_hold');assert.equal(r.metadata_saved,1);assert.equal(r.requests_this_slice,3);
  await assert.rejects(collectOwnedGmailArchiveSlice({...args,mailboxBindingRef:'b'.repeat(64),fetchImpl}),/gmail_archive_manifest_hold/);
  await assert.rejects(collectOwnedGmailArchiveSlice({...args,scope:'all',fetchImpl}),/gmail_archive_manifest_hold/);
  const done=await collectOwnedGmailArchiveSlice({...args,fetchImpl:async url=>{
   assert.ok(new URL(url).pathname.endsWith('/b'));return {ok:true,json:async()=>sent('b','buyer@example.test')};
  }});
  assert.equal(done.metadata_saved,2);assert.equal(done.requests_this_slice,1);assert.equal(done.coverage_verified,false);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
test('archive refuses a busy lock, truncated journal, or changed sent label',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-gmail-archive-'));
 try{
  const args={accessToken:token,checkpointDir:root,mailboxBindingRef:'a'.repeat(64),sleep:async()=>{},fetchImpl:async url=>new URL(url).pathname.endsWith('/messages')?{ok:true,json:async()=>({messages:[{id:'a'}]})}:{ok:true,json:async()=>inbound('a')}};
  fs.mkdirSync(path.join(root,'.archive-lock'),{mode:0o700});
  await assert.rejects(collectOwnedGmailArchiveSlice(args),/gmail_archive_lock_hold/);
  fs.rmdirSync(path.join(root,'.archive-lock'));
  assert.equal((await collectOwnedGmailArchiveSlice(args)).reason,'gmail_archive_sent_label_changed_hold');
  fs.writeFileSync(path.join(root,'metadata.jsonl'),'{',{mode:0o600});
  await assert.rejects(collectOwnedGmailArchiveSlice(args),/gmail_archive_journal_truncated_hold/);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
