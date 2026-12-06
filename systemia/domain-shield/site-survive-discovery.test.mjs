import test from 'node:test';
import assert from 'node:assert/strict';
import {recoveryDiscovery} from './site-survive-discovery.mjs';
const fixture={directoryUrl:'https://directory.example/recovery/',mirrorUrl:'https://mirror.example/fallback/'};
test('unapproved recovery defaults to noindex and no sitemap entry',()=>{
 const p=recoveryDiscovery(fixture);
 assert.equal(p.directoryRobots,'noindex,nofollow');
 assert.equal(p.mirrorRobots,'noindex,nofollow');
 assert.deepEqual(p.sitemapLocations,[]);
 assert.equal(p.publicationExecuted,false);
 assert.equal(p.dnsChangeAuthorized,false);
});
test('approved neutral directory preserves absolute canonical while mirror stays excluded',()=>{
 const p=recoveryDiscovery({...fixture,publicationApproved:true});
 assert.equal(p.directoryCanonical,fixture.directoryUrl);
 assert.equal(p.directoryRobots,'index,follow');
 assert.equal(p.mirrorRobots,'noindex,nofollow');
 assert.deepEqual(p.sitemapLocations,[fixture.directoryUrl]);
 assert.ok(!p.sitemapLocations.includes(fixture.mirrorUrl));
 assert.equal(p.publicationExecuted,false);
});
test('malformed or ambiguous discovery configurations fail closed',()=>{
 for(const directoryUrl of ['http://directory.example/','https://a:b@directory.example/','https://directory.example/?q=1','https://directory.example/#x',fixture.mirrorUrl])assert.throws(()=>recoveryDiscovery({...fixture,directoryUrl}));
 assert.throws(()=>recoveryDiscovery({...fixture,publicationApproved:'true'}));
});
