import test from 'node:test';
import assert from 'node:assert/strict';
import {createSiteSurvivePolicy,validRecoveryHtml,resolveSiteSurvive} from './site-survive-recovery.mjs';
const config={localRoute:'/recovery/example/',backups:[{label:'primary',url:'https://primary.example/'},{label:'secondary',url:'https://secondary.example/'}],requiredMarkers:['Example Business','https://contact.example/']};
const policy=createSiteSurvivePolicy(config);
const html='<html><h1>Example Business</h1><a href="https://contact.example/">Contact</a></html>';
const response=(body=html,opts={})=>new Response(body,{status:200,headers:{'content-type':'text/html'},...opts});
test('local recovery wins without outbound traffic',async()=>{
 let calls=0;
 assert.deepEqual(await resolveSiteSurvive({policy,localHtml:html,fetchImpl:async()=>{calls++;throw Error('offline')}}),{state:'local_ready',status:302,location:config.localRoute});
 assert.equal(calls,0);
});
test('only configured HTTPS backup receives a credential-free GET',async()=>{
 const calls=[];
 const result=await resolveSiteSurvive({policy,fetchImpl:async(url,opts)=>{calls.push([url,opts.method,opts.redirect,Object.keys(opts.headers)]);return response();}});
 assert.deepEqual(calls,[['https://primary.example/','GET','error',['accept']]]);
 assert.deepEqual(result,{state:'primary_independent_backup_ready',status:302,location:'https://primary.example/'});
});
test('secondary selected only after primary failure',async()=>{
 const calls=[];
 const result=await resolveSiteSurvive({policy,fetchImpl:async url=>{calls.push(url);return url.includes('primary')?response('offline',{status:503}):response();}});
 assert.equal(result.location,'https://secondary.example/');
 assert.deepEqual(calls,config.backups.map(x=>x.url));
});
test('malformed, redirected, oversized and unavailable responses fail closed',async()=>{
 for(const make of [()=>response('wrong identity'),()=>response(html+'[APP UNAVAILABLE]'),()=>response(' '.repeat(1048577)),()=>response(html,{headers:{'content-type':'application/json'}}),()=>response(html,{headers:{'content-type':'text/html','content-length':'1048577'}}),()=>new Response(null,{status:302,headers:{location:'https://untrusted.example/'}}),()=>({status:200,redirected:true}),()=>({status:200,url:'https://untrusted.example/'}),()=>{throw Error('offline')}]) {
  assert.deepEqual(await resolveSiteSurvive({policy,fetchImpl:async()=>make()}),{state:'no_verified_destination',status:503,location:null});
 }
});
test('policy refuses unsafe destinations and is immutable',()=>{
 for(const url of ['http://backup.example/','https://user:pass@backup.example/','https://backup.example/#frag','https://backup.example/?visitor=1'])assert.throws(()=>createSiteSurvivePolicy({...config,backups:[{label:'primary',url}]}));
 for(const localRoute of ['//evil.example/','/../x','/a%2fb','/a?visitor=1','/a#x','/\\evil'])assert.throws(()=>createSiteSurvivePolicy({...config,localRoute}));
 assert.throws(()=>createSiteSurvivePolicy({...config,requiredMarkers:[]}));
 assert.throws(()=>createSiteSurvivePolicy({...config,backups:[config.backups[0],config.backups[0]]}));
 assert.ok(Object.isFrozen(policy)&&Object.isFrozen(policy.backups)&&Object.isFrozen(policy.backups[0])&&Object.isFrozen(policy.requiredMarkers));
});
test('HTML identity markers are mandatory',()=>{
 assert.equal(validRecoveryHtml(html,policy),true);
 assert.equal(validRecoveryHtml(html.replace('https://contact.example/','https://fake.example/'),policy),false);
 assert.equal(validRecoveryHtml(null,policy),false);
});
