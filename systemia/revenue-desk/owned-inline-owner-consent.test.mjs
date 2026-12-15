import test from 'node:test';
import assert from 'node:assert/strict';
import {existingClient,verifyResidentReadonly,consentRequest,exchange,visual} from './owned-inline-owner-consent.mjs';
const cfg=(id,project)=>({installed:{client_id:id+'.apps.googleusercontent.com',client_secret:'test',project_id:project,auth_uri:'https://accounts.google.com/o/oauth2/auth',token_uri:'https://oauth2.googleapis.com/token'}});
const client=existingClient(cfg('read','read-project'));
const request=consentRequest({client,mailbox:'owner@example.test',redirect:'http://127.0.0.1:12345/callback',state:'a'.repeat(32),verifier:'b'.repeat(48)});
const scope='https://www.googleapis.com/auth/gmail.metadata https://www.googleapis.com/auth/gmail.send';
test('existing desktop client reused without new project',()=>{assert.equal(client.id,'read.apps.googleusercontent.com');assert.throws(()=>existingClient({web:{}}),/desktop_client/)});
test('online exact scopes and PKCE loopback',()=>{const u=new URL(request.url);assert.equal(u.searchParams.get('scope'),scope);assert.equal(u.searchParams.get('access_type'),'online');assert.equal(u.searchParams.get('code_challenge_method'),'S256');assert.equal(u.searchParams.get('include_granted_scopes'),'false');assert.equal(u.searchParams.get('state'),'a'.repeat(32))});
const run=patch=>exchange({client,request,code:'fake',fetchImpl:async(url,opts)=>{assert.equal(url,'https://oauth2.googleapis.com/token');assert.equal(opts.body.get('code_verifier'),'b'.repeat(48));return new Response(JSON.stringify({access_token:'synthetic-token-value',token_type:'Bearer',expires_in:3600,scope,...patch}))}});
test('temporary exact grant accepted',async()=>assert.equal(await run({}),'synthetic-token-value'));
test('broad or partial grant refused',async()=>{await assert.rejects(run({scope:scope+' https://mail.google.com/'}),/grant_scope/);await assert.rejects(run({scope:scope.split(' ')[0]}),/grant_scope/)});
test('unexpected refresh token held',()=>assert.rejects(run({refresh_token:'unexpected'}),/grant_scope/));
test('visible test card is 320x160 PNG',()=>{const p=Buffer.from(visual(),'base64');assert.equal(p.readUInt32BE(16),320);assert.equal(p.readUInt32BE(20),160);assert.ok(p.length>100)});

const readScope='https://www.googleapis.com/auth/gmail.readonly';
const binding={schema:'evercraft.gmail.readonly-binding.v1',client_id:client.id,expected_mailbox:'owner@example.test',scope:readScope,refresh_token:'synthetic-original-refresh'};
const resident=(patch={})=>verifyResidentReadonly({client,binding,mailbox:binding.expected_mailbox,fetchImpl:async(url,opts)=>{
 if(String(url).includes('/token')){assert.equal(opts.body.get('refresh_token'),binding.refresh_token);assert.equal(opts.body.get('client_id'),client.id);return new Response(JSON.stringify({access_token:'synthetic-read-token',token_type:'bearer',expires_in:3600,scope:readScope,...patch}))}
 return new Response(JSON.stringify({emailAddress:binding.expected_mailbox}));
}});
test('resident grant exact scope accepted',async()=>assert.equal(await resident(),'synthetic-read-token'));
test('resident scope broadened or omitted blocks canary',async()=>{await assert.rejects(resident({scope:readScope+' https://www.googleapis.com/auth/gmail.send'}),/scope_changed/);await assert.rejects(resident({scope:undefined}),/scope_unreported/)});
test('resident refresh rotation blocks canary',()=>assert.rejects(resident({refresh_token:'rotated'}),/rotation/));
test('temporary consent with combined readonly scope rejected',()=>assert.rejects(run({scope:scope+' '+readScope}),/grant_scope/));

// Exercise the same source-integrity gate used by the actual CLI, not only helpers.
import {verifySource} from './owned-draft-review-runner.mjs';
import {fileURLToPath} from 'node:url';
test('actual owner launcher source pin matches reviewed binding',()=>assert.doesNotThrow(()=>verifySource(fileURLToPath(new URL('.',import.meta.url)).replace(/\/$/,''))));

import {gifVisual} from './owned-inline-owner-consent.mjs';
import {buildRaw} from './owned-inline-self-send.mjs';
test('animated GIF fixture passes the real MIME builder and verifier',()=>{const image=Buffer.from(gifVisual(),'base64');assert.equal(image.subarray(0,6).toString(),'GIF89a');const raw=Buffer.from(buildRaw('owner@example.test','a'.repeat(32),image),'base64url').toString();assert.match(raw,/Content-Type: image\/gif/);assert.match(raw,/Content-Disposition: inline/)});
