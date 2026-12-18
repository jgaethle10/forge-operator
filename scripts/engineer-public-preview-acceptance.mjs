// Independent public acceptance: no login, no customer data, no state-changing request.
import fs from "node:fs";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
const url="https://fabric.systemiacommandcenters.com/engineer/";
const expected=fs.readFileSync(new URL("../public/apps/evercraft-academy/start.html",import.meta.url));
const hash=x=>crypto.createHash("sha256").update(x).digest("hex");
const source_revision=execFileSync("git",["rev-parse","HEAD"],{cwd:new URL("..",import.meta.url),encoding:"utf8"}).trim();
assert.match(source_revision,/^[a-f0-9]{40}$/);
const receipt={schema:"evercraft.academy.public-preview-proof.v1",observed_at:new Date().toISOString(),source_revision,url,expected_sha256:hash(expected),expected_bytes:expected.length,public_preview_verified:false,participant_ai_verified:false,requests:[],failures:[]};
try{
 for(const method of ["GET","HEAD"]){
  const row={method,status:null};receipt.requests.push(row);
  try{
  const r=await fetch(url,{method,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(12000)});
  Object.assign(row,{status:r.status,content_type:r.headers.get("content-type"),cache_control:r.headers.get("cache-control"),content_security_policy:r.headers.get("content-security-policy"),robots:r.headers.get("x-robots-tag")});
  assert.equal(r.status,200);
  assert.match(row.content_type||"",/text\/html/i);
  assert.equal(row.cache_control,"no-store");
  assert.match(row.content_security_policy||"",/connect-src 'none'/);
  assert.match(row.content_security_policy||"",/frame-ancestors 'none'/);
  assert.match(row.robots||"",/noindex/);
  const bytes=Buffer.from(await r.arrayBuffer());
  if(method==="GET"){row.sha256=hash(bytes);row.bytes=bytes.length;assert.equal(row.sha256,receipt.expected_sha256,"deployed page differs from canonical source");}
  else assert.equal(bytes.length,0);
  row.verified=true;
  }catch(e){
   row.verified=false;
   row.failure_kind=row.status===null?"transport_or_redirect":row.status!==200?"http_status":row.sha256&&row.sha256!==receipt.expected_sha256?"source_digest_mismatch":"response_boundary_or_body_failure";
   receipt.failures.push({method,kind:row.failure_kind,message:String(e?.message||"verification_failed").slice(0,300)});
  }
 }
 receipt.public_preview_verified=receipt.requests.length===2&&receipt.requests.every(r=>r.verified===true);
 if(!receipt.public_preview_verified)process.exitCode=1;
}catch(e){receipt.failure=String(e?.message||"verification_failed").slice(0,300);process.exitCode=1}
finally{fs.mkdirSync("artifacts/academy-public",{recursive:true});fs.writeFileSync("artifacts/academy-public/receipt.json",JSON.stringify(receipt,null,2));console.log(JSON.stringify(receipt,null,2))}
