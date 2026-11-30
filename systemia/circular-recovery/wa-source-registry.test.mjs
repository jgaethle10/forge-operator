import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const registry=JSON.parse(fs.readFileSync(new URL('./wa-source-acquisition.v1.json',import.meta.url),'utf8'));
test('all four Ecology downloads are exact same-origin attachments with preserved catalog aliases',()=>{
 assert.equal(registry.sources.length,4);
 assert.equal(new Set(registry.sources.map(s=>s.key)).size,4);
 assert.equal(new Set(registry.sources.map(s=>s.url)).size,4);
 for(const source of registry.sources){
  const u=new URL(source.url),alias=new URL(source.catalogAlias);
  assert.equal(u.origin,'https://ecology.wa.gov');
  assert.equal(alias.origin,u.origin);
  assert.equal(u.username+u.password+u.search+u.hash,'');
  assert.match(u.pathname,/^\/getattachment\/[0-9a-f-]{36}\/[A-Za-z0-9_.-]+\.xlsx$/);
  assert.equal(source.endpointEvidence.state,'owner_reported_http_301');
  assert.equal(source.endpointEvidence.bodyCaptured,false);
 }
 assert.equal(registry.ownerReportedCapture.sourceBytesIndependentlyRead,false);
});
