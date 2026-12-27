import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serveRewardsPreview } from '../systemia/mcp/rewards-public-route.mjs';
const repoRoot=fileURLToPath(new URL('../',import.meta.url));
function call(url,method='GET',root=repoRoot){
  const out={handled:false};
  const res={writeHead(status,headers){Object.assign(out,{status,headers})},end(body){out.body=body}};
  out.handled=serveRewardsPreview({url,method},res,{repoRoot:root});return out;
}
test('owned Rewards route returns exact approved assets and strict CSP',()=>{
  for(const [url,name] of [['/rewards/','index.html'],['/rewards/index.html','index.html'],['/rewards/app.mjs','app.mjs'],['/rewards/model.mjs','model.mjs']]){
    const r=call(url);assert.equal(r.status,200);assert.deepEqual(r.body,readFileSync(new URL('../public/rewards/'+name,import.meta.url)));
    assert.equal(r.headers['x-robots-tag'],'noindex, nofollow');
    assert.match(r.headers['content-security-policy'],/script-src 'self'/);
    assert.match(r.headers['content-security-policy'],/connect-src 'none'/);
    assert.equal(call(url,'HEAD').body,undefined);
  }
  assert.equal(call('/rewards?source=pilot').headers.location,'/rewards/');
  assert.match(call('/rewards/model.mjs').headers['content-type'],/javascript/);
  const html=call('/rewards/').body.toString();
  assert.match(html,/src="\.\/app\.mjs"/);
  assert.match(html,/Ask about joining the free pilot/);
  assert.match(html,/Nothing is submitted automatically/);
  assert.doesNotMatch(html,/<script[^>]*>\s*import/);
});
test('Rewards route denies mutations, unknown assets, and traversal',()=>{
  for(const method of ['POST','PUT','DELETE'])assert.equal(call('/rewards/',method).status,405);
  for(const path of ['/rewards/../home','/rewards/%2e%2e/home','/rewards/private.json'])assert.equal(call(path).status,404);
  assert.equal(call('/home').handled,false);
  assert.equal(call('/rewards/','GET',repoRoot+'/missing').status,503);
});
test('Fabric explicitly delegates to reviewed Rewards route',()=>{
 const runtime=readFileSync(new URL('../systemia/mcp/fabric-local-runtime.mjs',import.meta.url),'utf8');
 assert.match(runtime,/import \{ serveRewardsPreview \} from '\.\/rewards-public-route\.mjs'/);
 assert.match(runtime,/if \(serveRewardsPreview\(req,res,\{repoRoot:ownedPublicRoot\}\)\) return;/);
});
