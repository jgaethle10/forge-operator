import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {runGmailArchiveHeartbeat} from './owned-gmail-archive-heartbeat.mjs';
const t=Date.parse('2026-12-16T18:00:00Z');
const valid={state:'checkpoint_saved',scope:'sent',checkpoint_saved:true,coverage_verified:false,
 full_history_confirmed:false,send_authority:false,provider_send_performed:false,requests_this_slice:50,
 metadata_saved:137,listed_ids:6155,listing_exhausted:true};
function fixture(){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'archive-pulse-'));
 const root=path.join(home,'.local/state/evercraft-revenue-desk'),dir=path.join(root,'gmail-sent-archive-v1');
 fs.mkdirSync(dir,{recursive:true,mode:0o700});fs.chmodSync(root,0o700);
 fs.writeFileSync(path.join(dir,'listing.json'),'{}',{mode:0o600});
 const args={enabled:true,hostname:'NextGen',home,root,tick:Math.floor(t/300000),now:new Date(t)};
 return {home,dir,args,close:()=>fs.rmSync(home,{recursive:true,force:true})};
}
const at=(args,minutes)=>({...args,now:new Date(t+minutes*60000),tick:Math.floor((t+minutes*60000)/300000)});
test('existing heartbeat only: disabled, CI, duplicate, wrong host and wrong binding never collect',async()=>{
 const f=fixture();try{
  for(const change of [{enabled:false},{githubActions:true},{companyDuplicate:true},{hostname:'penguin'},{root:'/wrong'},{tick:0}]){
   const r=await runGmailArchiveHeartbeat({...f.args,...change,collect:async()=>assert.fail('must not collect')});
   assert.equal(r.provider_requests,0);
  }
 }finally{f.close()}
});
test('one slice per 15 minutes and duplicate suppression persist across invocations',async()=>{
 const f=fixture();let calls=0;
 try{
  const args={...f.args,collect:async()=>{calls++;return valid}};
  assert.equal((await runGmailArchiveHeartbeat(args)).metadata_saved,137);
  assert.equal((await runGmailArchiveHeartbeat(args)).status,'archive_cadence_not_due');
  assert.equal((await runGmailArchiveHeartbeat(at(args,5))).provider_requests,0);
  assert.equal((await runGmailArchiveHeartbeat(at(args,15))).status,'checkpoint_saved');
  assert.equal(calls,2);
  const file=path.join(f.dir,'heartbeat-receipt.json');
  assert.equal(fs.statSync(file).mode&0o077,0);
  assert.equal(JSON.parse(fs.readFileSync(file)).coverage_verified,false);
 }finally{f.close()}
});
test('provider hold is durable and subsequent heartbeat cannot silently retry',async()=>{
 const f=fixture();try{
  const r=await runGmailArchiveHeartbeat({...f.args,collect:async()=>({...valid,state:'held',reason:'gmail_metadata_rate_limited_hold',requests_this_slice:1})});
  assert.equal(r.status,'held');
  assert.equal((await runGmailArchiveHeartbeat({...at(f.args,30),collect:async()=>assert.fail('held') })).status,'operator_review_hold');
 }finally{f.close()}
});
test('uncertain attempt, invalid result and completed archive fail closed or stay complete',async()=>{
 const f=fixture();try{
  const file=path.join(f.dir,'heartbeat-receipt.json');
  fs.writeFileSync(file,JSON.stringify({schema:'evercraft.systemia.gmail-archive-heartbeat.v1',tick:f.args.tick,at:f.args.now.toISOString(),status:'attempt_in_progress'}),{mode:0o600});
  assert.equal((await runGmailArchiveHeartbeat({...at(f.args,30),collect:async()=>assert.fail('uncertain') })).status,'operator_review_hold');
  fs.unlinkSync(file);
  assert.equal((await runGmailArchiveHeartbeat({...f.args,collect:async()=>({...valid,send_authority:true})})).status,'held');
  fs.unlinkSync(file);
  const done={...valid,state:'listed_archive_collected',listed_archive_collected:true,metadata_saved:6155,requests_this_slice:1};
  assert.equal((await runGmailArchiveHeartbeat({...f.args,collect:async()=>done})).status,'listed_archive_collected');
  assert.equal((await runGmailArchiveHeartbeat({...at(f.args,30),collect:async()=>assert.fail('complete') })).status,'listed_archive_collected');
 }finally{f.close()}
});
test('missing initial checkpoint and concurrent pulse lock do not initialize a second archive',async()=>{
 const f=fixture();try{
  fs.unlinkSync(path.join(f.dir,'listing.json'));
  assert.equal((await runGmailArchiveHeartbeat({...f.args,collect:async()=>assert.fail('new archive') })).status,'existing_archive_required');
  fs.mkdirSync(path.join(f.dir,'.heartbeat-lock'),{mode:0o700});
  assert.equal((await runGmailArchiveHeartbeat({...f.args,collect:async()=>assert.fail('busy') })).status,'archive_binding_or_lock_hold');
 }finally{f.close()}
});
