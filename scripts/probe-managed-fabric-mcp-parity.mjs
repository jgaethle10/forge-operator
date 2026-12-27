#!/usr/bin/env node
// Read-only MCP behavioral comparison. No checkout, private tool or route lease calls.
import {readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import assert from 'node:assert/strict';
const needed=['list_evercraft_capabilities','match_evercraft_capability','get_evercraft_connection_options'];
export async function collect(rpc){
 const init=await rpc('initialize',{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'fabric-managed-preflight',version:'1'}});
 assert.equal(typeof init.protocolVersion,'string');
 assert.ok(init.protocolVersion);
 const listing=await rpc('tools/list',{});
 assert.ok(Array.isArray(listing.tools)&&!listing.nextCursor);
 const names=listing.tools.map(t=>t.name);
 assert.equal(new Set(names).size,names.length);
 assert.ok(needed.every(n=>names.includes(n)));
 const capabilities=[];let offset=0,total=null;
 for(let page=0;page<100;page++){
  const result=await rpc('tools/call',{name:'list_evercraft_capabilities',arguments:{limit:100,offset}});
  const out=result.structuredContent;
  assert.ok(!result.isError&&out?.ok===true&&out.transactional===false&&out.external_action_taken===false);
  assert.ok(Array.isArray(out.capabilities)&&out.capabilities.length<=100&&out.offset===offset&&out.returned===out.capabilities.length);
  assert.ok(Number.isSafeInteger(out.total)&&out.total>0&&out.total<=10000);
  if(total===null)total=out.total;
  assert.equal(out.total,total);
  capabilities.push(...out.capabilities);
  if(out.next_offset===null){assert.equal(capabilities.length,total);break;}
  assert.ok(out.capabilities.length>0&&out.next_offset===offset+out.capabilities.length&&out.next_offset<total);
  offset=out.next_offset;
 }
 assert.equal(capabilities.length,total);
 const ids=capabilities.map(c=>c.public_id);
 assert.ok(ids.every(x=>typeof x==='string'&&x.length>0));
 assert.equal(new Set(ids).size,ids.length);
 const id='findmypart-paid-hunt-v1';
 assert.ok(ids.includes(id));
 const options=await rpc('tools/call',{name:'get_evercraft_connection_options',arguments:{public_id:id}});
 const opt=options.structuredContent;
 assert.ok(!options.isError&&opt?.ok===true&&opt.transactional===false&&opt.external_action_taken===false);
 assert.equal(opt.public_id,id);
 assert.equal(opt.buyer_checkout_available,false);
 assert.ok(Array.isArray(opt.human_buyer_options)&&opt.human_buyer_options.length===0);
 return {protocol:init.protocolVersion,tools:listing.tools.sort((a,b)=>a.name.localeCompare(b.name)),capabilities:capabilities.sort((a,b)=>a.public_id.localeCompare(b.public_id)),options:opt};
}
export function rpcFor(origin){
 let id=0;
 return async (method,params)=>{
  assert.ok(['initialize','tools/list','tools/call'].includes(method));
  if(method==='tools/call')assert.ok(['list_evercraft_capabilities','get_evercraft_connection_options'].includes(params.name));
  const requestId=++id;
  const response=await fetch(origin+'/mcp',{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:requestId,method,params})});
  assert.equal(response.status,200);
  const raw=await response.text();
  const payload=raw.trim().startsWith('{')?raw:raw.split(/\r?\n/).find(s=>s.startsWith('data: ')&&s.slice(6).trim().startsWith('{'))?.slice(6);
  const parsed=JSON.parse(payload);
  assert.ok(parsed.jsonrpc==='2.0'&&parsed.id===requestId&&!parsed.error&&parsed.result);
  return parsed.result;
 };
}
async function selfTest(){
 const mock=async(method,params)=>{
  if(method==='initialize')return {protocolVersion:'2025-03-26'};
  if(method==='tools/list')return {tools:needed.map(name=>({name}))};
  if(params.name==='get_evercraft_connection_options')return {structuredContent:{ok:true,transactional:false,external_action_taken:false,public_id:params.arguments.public_id,buyer_checkout_available:false,human_buyer_options:[]}};
  const all=[{public_id:'findmypart-paid-hunt-v1'},...Array.from({length:100},(_,i)=>({public_id:'test-'+i}))];
  const offset=params.arguments.offset,capabilities=all.slice(offset,offset+100);
  return {structuredContent:{ok:true,transactional:false,external_action_taken:false,offset,returned:capabilities.length,total:all.length,capabilities,next_offset:offset+capabilities.length<all.length?offset+capabilities.length:null}};
 };
 assert.equal((await collect(mock)).capabilities.length,101);
 await assert.rejects(()=>collect(async(m,p)=>{const r=await mock(m,p);if(p?.name==='list_evercraft_capabilities')r.structuredContent.next_offset=0;return r;}));
 await assert.rejects(()=>collect(async(m,p)=>{const r=await mock(m,p);if(p?.name==='get_evercraft_connection_options')r.structuredContent.buyer_checkout_available=true;return r;}));
 console.log('3 synthetic MCP assertions PASS');
}
async function main(){
 if(process.argv.includes('--self-test'))return selfTest();
 const file=join(homedir(),'.local/state/evercraft/organism/compute/control/yard/evercraft-fabric-local-resident.json');
 const record=JSON.parse(await readFile(file,'utf8')), u=new URL(record.result.local_url);
 assert.ok(u.protocol==='http:'&&u.hostname==='127.0.0.1'&&u.port&&!u.username&&!u.password&&u.pathname==='/'&&!u.search&&!u.hash);
 const origins=['http://127.0.0.1:8787',u.origin,'https://fabric.systemiacommandcenters.com'];
 const health=async origin=>{const r=await fetch(origin+'/health',{redirect:'error',signal:AbortSignal.timeout(10000),headers:{'cache-control':'no-cache'}});assert.equal(r.status,200);return r.json();};
 const pre=await Promise.all(origins.map(health));
 assert.ok(record.state==='ready'&&record.result.instance_id&&record.receipt.receipt_hash&&pre[1].instance_id===record.result.instance_id&&pre[1].deployment_receipt_bound===true&&pre[1].deployment_receipt_ref===record.receipt.receipt_hash);
 const results=await Promise.all(origins.map(o=>collect(rpcFor(o))));
 const post=await Promise.all(origins.map(health));
 const after=JSON.parse(await readFile(file,'utf8'));
 assert.ok(after.state===record.state&&after.result.instance_id===record.result.instance_id&&after.result.local_url===record.result.local_url&&after.receipt.receipt_hash===record.receipt.receipt_hash);
 assert.ok(pre.every((h,i)=>h.ok===true&&h.service==='evercraft-fabric-local'&&h.instance_id&&h.instance_id===post[i].instance_id&&h.source_release_ref===post[i].source_release_ref&&h.source_release_ref===pre[1].source_release_ref&&h.capability_count===results[i].capabilities.length));
 const compare=(a,b)=>({protocol:a.protocol===b.protocol,tools:isDeepStrictEqual(a.tools,b.tools),catalog:isDeepStrictEqual(a.capabilities,b.capabilities),connection_options:isDeepStrictEqual(a.options,b.options)});
 const managed=compare(results[0],results[1]),publicParity=compare(results[0],results[2]);
 const pass=[...Object.values(managed),...Object.values(publicParity)].every(Boolean);
 console.log(JSON.stringify({schema:'evercraft.fabric.managed-mcp-preflight.v1',actual_mcp_protocol_verified:pass,managed,public:publicParity,capability_counts:results.map(x=>x.capabilities.length),cutover_authorized:false,paid_checkout_verified:false,production_mutations:0},null,2));
 if(!pass)process.exitCode=1;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(e=>{console.error(JSON.stringify({error_type:e.name,actual_mcp_protocol_verified:false,cutover_authorized:false,production_mutations:0}));process.exitCode=1});
