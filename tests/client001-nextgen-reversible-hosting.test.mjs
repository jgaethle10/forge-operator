import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {composeIsolatedHttpRehearsal,stageSandboxRelease,
 switchSandboxPointer,decodeRawHttp} from '../scripts/client001-nextgen-reversible-hosting.mjs';
import {sha256,syntheticTenantHost} from '../scripts/client001-caddy-coexistence.mjs';

const installer=fs.readFileSync('scripts/install-fabric-owned-edge.sh','utf8');
const fragment=fs.readFileSync('infra/evercraft-edge/client001-on-the-go/Caddyfile.example','utf8');

test('isolated Caddyfile preserves exact Fabric proxy while removing public-only reachability',()=>{
 const config=composeIsolatedHttpRehearsal(installer,fragment);
 assert.match(config,/http_port 18080/);
 assert.match(config,/auto_https off/);
 assert.match(config,/http:\/\/\{\$EVERCRAFT_PUBLIC_HOST\}:18080 \{/);
 assert.match(config,/reverse_proxy 127\.0\.0\.1:8787/);
 assert.match(config,/http:\/\/\{\$CLIENT001_DOMAIN\}:18080 \{/);
 assert.doesNotMatch(config,/www\.\{\$CLIENT001_DOMAIN\}/);
 assert.match(config,/root \* \/srv\/rehearsal\/current/);
 assert.doesNotMatch(config,/root \* \/srv\/evercraft\/client001\/current/);
 assert.match(config,/X-Robots-Tag "noindex, nofollow, noarchive"/);
 assert.match(config,/respond 404/);
 assert.match(config,/handle \/healthz/);
 assert.match(config,/handle \/robots\.txt/);
 assert.doesNotMatch(config,/tls internal|reverse_proxy localhost|github\.io|Base44/);
 assert.equal(syntheticTenantHost,'onthego.evercraftsites.invalid');
});

test('fail closed on installer drift and missing approved tenant fragment',()=>{
 assert.throws(()=>composeIsolatedHttpRehearsal('not installer',fragment),
  /canonical_installer_edge_config_not_found/);
 assert.throws(()=>composeIsolatedHttpRehearsal(installer,'another.site { respond "bad" }'),
  /candidate_missing_exact_host_guard/);
 assert.throws(()=>composeIsolatedHttpRehearsal(installer,fragment+'\nreverse_proxy localhost:3000'),
  /candidate_must_remain_static_public_ca/);
});

test('sandbox release has exact digest name and pointer can switch and roll back',()=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'client001-revert-unit-'));
 try{
  const releases=path.join(home,'releases');
  fs.mkdirSync(releases);
  const prior=Buffer.from('<html>SYNTHETIC PREVIOUS</html>');
  const current=Buffer.from('<html>CLIENT001 NEW CANDIDATE</html>');
  const p=stageSandboxRelease(releases,prior);
  const c=stageSandboxRelease(releases,current);
  assert.equal(p.digest,sha256(prior));
  assert.equal(c.digest,sha256(current));
  assert.ok(switchSandboxPointer(home,p.digest));
  assert.deepEqual(fs.readFileSync(path.join(home,'current','index.html')),prior);
  assert.ok(switchSandboxPointer(home,c.digest));
  assert.deepEqual(fs.readFileSync(path.join(home,'current','index.html')),current);
  assert.ok(switchSandboxPointer(home,p.digest));
  assert.deepEqual(fs.readFileSync(path.join(home,'current','index.html')),prior);
  assert.throws(()=>switchSandboxPointer(home,'../../etc'),/invalid_sandbox_release_digest/);
  assert.equal(fs.readdirSync(releases).length,2);
 }finally{fs.rmSync(home,{recursive:true,force:true})}
});

test('source-only executable cannot create production Caddyfile or public listeners',()=>{
 const script=fs.readFileSync('scripts/client001-nextgen-reversible-hosting.mjs','utf8');
 assert.match(script,/--network','none'/);
 assert.match(script,/--read-only/);
 assert.match(script,/--cap-drop','ALL'/);
 assert.match(script,/--pull','never'/);
 assert.doesNotMatch(script,/spawnSync\(['"](?:sudo|systemctl|ssh)|fs\.writeFileSync\(['"]\/etc\/evercraft\//);
 assert.doesNotMatch(script,/--publish|--publish-all|(?:^|[^\w])-p\s*\d/m);
 assert.match(script,/PASS_SANDBOX_ROLLBACK/);
 assert.match(script,/production_current_modified:false/);
 assert.match(script,/public_deploy_performed:false/);
});

test('exact raw HTTP parser preserves body bytes for identity and chunked payloads',()=>{
 const regular=decodeRawHttp('HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello');
 assert.deepEqual(regular,{status:200,body:'hello'});
 const chunked=decodeRawHttp('HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n0\r\n\r\n');
 assert.deepEqual(chunked,{status:200,body:'hello'});
 const notFound=decodeRawHttp('HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n');
 assert.equal(notFound.status,404);
 assert.equal(notFound.body,'');
 assert.equal(decodeRawHttp('').status,null);
});
