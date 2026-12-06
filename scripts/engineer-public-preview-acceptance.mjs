// Independent public acceptance: no login, no customer data, no state-changing request.
import fs from "node:fs";
import crypto from "node:crypto";
import assert from "node:assert/strict";
const url="https://fabric.systemiacommandcenters.com/engineer/";
const expected=fs.readFileSync(new URL("../public/apps/evercraft-academy/start.html",import.meta.url));
const hash=x=>crypto.createHash("sha256").update(x).digest("hex");
const receipt={schema:"evercraft.academy.public-preview-proof.v1",observed_at:new Date().toISOString(),url,expected_sha256:hash(expected),public_preview_verified:false,participant_ai_verified:false,requests:[]};
try{
 for(const method of ["GET","HEAD"]){
  const r=await fetch(url,{method,redirect:"error",signal:AbortSignal.timeout(12000)});
  const row={method,status:r.status,content_type:r.headers.get("content-type"),cache_control:r.headers.get("cache-control"),content_security_policy:r.headers.get("content-security-policy"),robots:r.headers.get("x-robots-tag")};
  receipt.requests.push(row);
  assert.equal(r.status,200);
  assert.match(row.content_type||"",/text\/html/i);
  assert.equal(row.cache_control,"no-store");
  assert.match(row.content_security_policy||"",/connect-src 'none'/);
  assert.match(row.content_security_policy||"",/frame-ancestors 'none'/);
  assert.match(row.robots||"",/noindex/);
  const bytes=Buffer.from(await r.arrayBuffer());
  if(method==="GET"){row.sha256=hash(bytes);row.bytes=bytes.length;assert.equal(row.sha256,receipt.expected_sha256,"deployed page differs from canonical source");}
  else assert.equal(bytes.length,0);
 }
 receipt.public_preview_verified=true;
}catch(e){receipt.failure=String(e?.message||"verification_failed").slice(0,300);process.exitCode=1}
finally{fs.mkdirSync("artifacts/academy-public",{recursive:true});fs.writeFileSync("artifacts/academy-public/receipt.json",JSON.stringify(receipt,null,2));console.log(JSON.stringify(receipt,null,2))}
