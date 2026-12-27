import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {pollWingInbox} from './client.mjs';

const wing='nextgen-research',peer='systemia-research';
const item=(id='a',bytes=3,fromWing=peer)=>({id:id.repeat(32),ciphertextSha256:'b'.repeat(64),bytes,fromWing});
async function fixture(t,items,{body='abcd',rawList=null}={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'research-poll-'));
 const inbox=path.join(root,'inbox');fs.mkdirSync(inbox,{mode:0o700});
 const tokenFile=path.join(root,'token');fs.writeFileSync(tokenFile,'a'.repeat(64),{mode:0o600});
 const calls=[];
 const server=http.createServer((req,res)=>{
  calls.push(req.url);
  if(req.url.startsWith('/v1/inbox')){
   res.setHeader('Content-Type','application/json');
   res.end(rawList??JSON.stringify({schema:'evercraft.wing-broker.inbox.v1',wing,items}));
  }else if(req.url.endsWith('/blob'))res.end(body);
  else{res.statusCode=500;res.end('unexpected');}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));fs.rmSync(root,{recursive:true,force:true});});
 return {calls,inbox,args:{baseUrl:'http://127.0.0.1:'+server.address().port,tokenFile,wing,destinationDir:inbox,senderVerifyPublicKeys:{[peer]:'unused-in-denial-fixtures'}}};
}
test('research poll holds oversized first envelope without touching the next item',async t=>{
 const f=await fixture(t,[item('a',256*1024+1),item('c')]);
 const r=await pollWingInbox(f.args);
 assert.equal(r.received,0);assert.equal(r.results.length,1);
 assert.equal(r.results[0].reason,'research_peer_or_size_denied');
 assert.equal(f.calls.length,1);assert.deepEqual(fs.readdirSync(f.inbox),[]);
});
test('research poll denies cross-wing signer configuration before network',async t=>{
 const f=await fixture(t,[item()]);
 await assert.rejects(pollWingInbox({...f.args,senderVerifyPublicKeys:{[peer]:'unused',harbor:'unused'}}),/research_peer_scope/);
 assert.deepEqual(f.calls,[]);
});
test('research poll discards overlong partial transfer and leaves no ACK or custody',async t=>{
 const f=await fixture(t,[item(),item('c')]);
 const r=await pollWingInbox(f.args);
 assert.equal(r.received,0);assert.equal(r.results.length,1);
 assert.equal(r.results[0].reason,'research_transfer_held');
 assert.equal(f.calls.length,2);assert.deepEqual(fs.readdirSync(f.inbox),[]);
});
test('research poll refuses oversized inbox JSON before parsing',async t=>{
 const f=await fixture(t,[],{rawList:' '.repeat(64*1024+1)});
 await assert.rejects(pollWingInbox(f.args),/research_response_limit/);
 assert.equal(f.calls.length,1);assert.deepEqual(fs.readdirSync(f.inbox),[]);
});
test('research poll never promotes same-length corrupted ciphertext',async t=>{
 const f=await fixture(t,[item()],{body:'abc'});
 const r=await pollWingInbox(f.args);
 assert.equal(r.received,0);assert.equal(r.results[0].state,'HELD');
 assert.deepEqual(fs.readdirSync(f.inbox),[]);assert.equal(f.calls.length,2);
});
