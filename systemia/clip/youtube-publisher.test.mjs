import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createYouTubePublisherAdapter } from './youtube-publisher.mjs';

const CHANNEL='UC'+'a'.repeat(22);
function fixtureAdapter(config){
  const stateRoot=config.publishStateRoot??fs.mkdtempSync(path.join(os.tmpdir(),'clip-youtube-claims-'));
  const upstream=config.fetchImpl;
  let lastId=null,requestedPrivacy='private';
  return createYouTubePublisherAdapter({
    expectedChannelId:CHANNEL,publishStateRoot:stateRoot,...config,
    fetchImpl:async(url,init)=>{
      if(init.method==='GET'&&url.startsWith('https://www.googleapis.com/youtube/v3/channels?')){
        return config.identityResponse??response(200,{body:{items:[{id:CHANNEL}]}});
      }
      if(init.method==='GET'&&url.startsWith('https://www.googleapis.com/youtube/v3/videos?')){
        return config.videoReadback??response(200,{body:{items:[{id:lastId,snippet:{channelId:CHANNEL},status:{privacyStatus:requestedPrivacy,uploadStatus:'processed'}}]}});
      }
      if(init.method==='POST')requestedPrivacy=JSON.parse(init.body).status.privacyStatus;
      const res=await upstream(url,init);
      if(init.method==='PUT'&&(res.status===200||res.status===201)){
        try{lastId=JSON.parse(await res.text()).id}catch{}
      }
      return res;
    },
  });
}

const digest=(file)=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function response(status,{headers={},body={}}={}){
  const lower=Object.fromEntries(Object.entries(headers).map(([k,v])=>[k.toLowerCase(),v]));
  return {
    status,
    headers:{get(name){return lower[String(name).toLowerCase()]??null;}},
    async text(){return body===null?'':typeof body==='string'?body:JSON.stringify(body);},
  };
}

test('uploads a video through a resumable YouTube session in 256KB chunks',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'clip-youtube-'));
  const file=path.join(root,'master.mp4');
  fs.writeFileSync(file,Buffer.alloc(600000,7));
  const calls=[];
  const session='https://www.googleapis.com/upload/youtube/v3/videos?upload_id=session-1';
  const fetchImpl=async(url,init={})=>{
    calls.push({url,method:init.method,headers:init.headers,body:init.body});
    if(init.method==='POST'){
      return response(200,{headers:{Location:session},body:null});
    }
    const range=init.headers?.['Content-Range'];
    if(range==='bytes 0-262143/600000'){
      return response(308,{headers:{Range:'bytes=0-262143'},body:null});
    }
    if(range==='bytes 262144-524287/600000'){
      return response(308,{headers:{Range:'bytes=0-524287'},body:null});
    }
    if(range==='bytes 524288-599999/600000'){
      return response(201,{body:{id:'video-123',status:{privacyStatus:'private'}}});
    }
    throw new Error('unexpected request '+init.method+' '+url+' '+range);
  };

  const adapter=fixtureAdapter({
    accessToken:'token',
    verified:true,
    allowPublish:true,
    chunkSizeBytes:256*1024,
    retryBaseMs:0,
    fetchImpl,
  });
  const result=await adapter.publish({
    requestId:'publish-1',
    mediaPath:file,
    mediaSha256:digest(file),
    metadata:{
      title:'World in Motion',
      description:'Proof-backed video.',
      tags:['evercraft','fallen'],
      privacyStatus:'public',
    },
    brandKey:'evercraft-journal',
    authorizationRef:'policy:clip-autopublish',
  });

  assert.equal(result.state,'published');
  assert.equal(result.remoteId,'video-123');
  assert.equal(result.observedPrivacyStatus,'public');
  assert.equal(result.providerReadbackVerified,true);
  assert.equal(result.mediaSha256,digest(file));
  assert.equal(calls.filter(call=>call.method==='PUT').length,3);
  const init=JSON.parse(calls[0].body);
  assert.equal(init.snippet.title,'World in Motion');
  assert.equal(init.status.privacyStatus,'public');
  assert.equal(calls[0].headers['X-Upload-Content-Length'],'600000');
});

test('paid or live publishing requires explicit adapter authorization before network calls',async()=>{
  let called=false;
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'clip-youtube-auth-'));
  const file=path.join(root,'master.mp4');
  fs.writeFileSync(file,'video');
  const adapter=fixtureAdapter({
    accessToken:'token',
    verified:true,
    allowPublish:false,
    fetchImpl:async()=>{called=true;throw new Error('should not call');},
  });
  await assert.rejects(()=>adapter.publish({
    requestId:'publish-2',
    mediaPath:file,
    mediaSha256:digest(file),
    metadata:{title:'No'},
    brandKey:'evercraft',
    authorizationRef:'policy:test',
  }),/youtube_publish_not_authorized/);
  assert.equal(called,false);
});

test('media digest is reverified before starting a YouTube session',async()=>{
  let called=false;
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'clip-youtube-digest-'));
  const file=path.join(root,'master.mp4');
  fs.writeFileSync(file,'video');
  const adapter=fixtureAdapter({
    accessToken:'token',
    verified:true,
    allowPublish:true,
    fetchImpl:async()=>{called=true;throw new Error('should not call');},
  });
  await assert.rejects(()=>adapter.publish({
    requestId:'publish-3',
    mediaPath:file,
    mediaSha256:'0'.repeat(64),
    metadata:{title:'No'},
    brandKey:'evercraft',
    authorizationRef:'policy:test',
  }),/youtube_media_digest_mismatch/);
  assert.equal(called,false);
});

test('308 without Range resends from byte zero instead of skipping data',async(t)=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'clip-youtube-range-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const file=path.join(root,'master.mp4');
  fs.writeFileSync(file,Buffer.alloc(300000,7));
  const ranges=[];
  const adapter=fixtureAdapter({
    accessToken:'test',verified:true,allowPublish:true,chunkSizeBytes:256*1024,retryBaseMs:0,
    fetchImpl:async(url,init)=>{
      if(init.method==='POST') return response(200,{headers:{Location:'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=session'}});
      ranges.push(init.headers['Content-Range']);
      if(ranges.length===1) return response(308);
      if(ranges.length===2) return response(308,{headers:{Range:'bytes=0-262143'}});
      return response(201,{body:{id:'test-video',status:{privacyStatus:'private'}}});
    },
  });
  const result=await adapter.publish({mediaPath:file,mediaSha256:digest(file),metadata:{title:'Test'}});
  assert.equal(result.state,'published');
  assert.deepEqual(ranges,['bytes 0-262143/300000','bytes 0-262143/300000','bytes 262144-299999/300000']);
});

test('repeated missing acknowledgements stop without creating another upload session',async(t)=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'clip-youtube-stall-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const file=path.join(root,'master.mp4');
  fs.writeFileSync(file,Buffer.alloc(300000,7));
  let posts=0,puts=0;
  const adapter=fixtureAdapter({
    accessToken:'test',verified:true,allowPublish:true,chunkSizeBytes:256*1024,maxRetries:2,retryBaseMs:0,
    fetchImpl:async(url,init)=>{
      if(init.method==='POST'){posts++;return response(200,{headers:{Location:'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=session'}});}
      puts++;
      return response(308);
    },
  });
  const result=await adapter.publish({mediaPath:file,mediaSha256:digest(file),metadata:{title:'Test'}});
  assert.equal(result.state,'reconciliation_required');
  assert.equal(result.automaticRetryAllowed,false);
  assert.equal(posts,1);
  assert.equal(puts,3);
});

test('lost final response and unavailable status probe require reconciliation',async(t)=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'clip-youtube-lost-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const file=path.join(root,'master.mp4');
  fs.writeFileSync(file,'video');
  const calls=[];
  const adapter=fixtureAdapter({
    accessToken:'test',verified:true,allowPublish:true,retryBaseMs:0,
    fetchImpl:async(url,init)=>{
      calls.push(init.method);
      if(init.method==='POST')return response(200,{headers:{Location:'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=session'}});
      if(init.headers['Content-Range'].startsWith('bytes */'))return response(503);
      throw Error('connection lost');
    },
  });
  const result=await adapter.publish({mediaPath:file,mediaSha256:digest(file),metadata:{title:'Test'}});
  assert.equal(result.state,'reconciliation_required');
  assert.equal(result.providerMayHavePublished,true);
  assert.equal(result.automaticRetryAllowed,false);
  assert.deepEqual(calls,['POST','PUT','PUT']);
});

test('invalid acknowledged range cannot skip unsubmitted data',async(t)=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'clip-youtube-invalid-range-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const file=path.join(root,'master.mp4');
  fs.writeFileSync(file,Buffer.alloc(600000,7));
  let puts=0;
  const adapter=fixtureAdapter({
    accessToken:'test',verified:true,allowPublish:true,chunkSizeBytes:256*1024,retryBaseMs:0,
    fetchImpl:async(url,init)=>{
      if(init.method==='POST')return response(200,{headers:{Location:'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=session'}});
      puts++;
      return response(308,{headers:{Range:'bytes=0-599999'}});
    },
  });
  const result=await adapter.publish({mediaPath:file,mediaSha256:digest(file),metadata:{title:'Test'}});
  assert.equal(result.state,'reconciliation_required');
  assert.equal(puts,1);
});

test('durable account/media claim blocks replay across separate adapter instances and changed metadata',async(t)=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'clip-youtube-replay-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const file=path.join(root,'master.mp4');
  const state=path.join(root,'state');
  fs.mkdirSync(state,{mode:0o700});
  fs.writeFileSync(file,'video');
  let posts=0;
  const config={accessToken:'test',verified:true,allowPublish:true,publishStateRoot:state,
    fetchImpl:async(url,init)=>{
      if(init.method==='POST'){posts++;return response(200,{headers:{Location:'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=session'}});}
      return response(201,{body:{id:'remote-video',status:{privacyStatus:'private'}}});
    }};
  const input={requestId:'original',mediaPath:file,mediaSha256:digest(file),metadata:{title:'Original'}};
  assert.equal((await fixtureAdapter(config).publish(input)).state,'published');
  const second=await fixtureAdapter(config).publish({...input,requestId:'changed',metadata:{title:'Renamed'}});
  assert.equal(second.state,'reconciliation_required');
  assert.equal(second.remoteId,'remote-video');
  assert.equal(second.automaticRetryAllowed,false);
  assert.equal(posts,1);
  const stored=JSON.parse(fs.readFileSync(path.join(state,fs.readdirSync(state)[0]),'utf8'));
  assert.equal(stored.state,'published');
  assert.equal(stored.remote_id,'remote-video');
});

test('simultaneous calls share one atomic account/media claim',async(t)=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'clip-youtube-concurrent-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const file=path.join(root,'master.mp4'),state=path.join(root,'state');
  fs.mkdirSync(state,{mode:0o700});fs.writeFileSync(file,'video');
  let posts=0;
  const config={accessToken:'test',verified:true,allowPublish:true,publishStateRoot:state,
    fetchImpl:async(url,init)=>{
      if(init.method==='POST'){posts++;return response(200,{headers:{Location:'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=session'}});}
      return response(201,{body:{id:'remote-video'}});
    }};
  const input={mediaPath:file,mediaSha256:digest(file),metadata:{title:'Test'}};
  const results=await Promise.all([fixtureAdapter(config).publish(input),fixtureAdapter(config).publish(input)]);
  assert.deepEqual(results.map(x=>x.state).sort(),['published','reconciliation_required']);
  assert.equal(posts,1);
});

test('unknown or mismatched channel and unsafe state root never initiate upload',async(t)=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'clip-youtube-identity-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const file=path.join(root,'master.mp4'),state=path.join(root,'state');
  fs.mkdirSync(state,{mode:0o700});fs.writeFileSync(file,'video');
  let calls=0;
  const config={accessToken:'test',verified:true,allowPublish:true,publishStateRoot:state,
    fetchImpl:async()=>{calls++;throw Error('unexpected provider write');}};
  const input={mediaPath:file,mediaSha256:digest(file),metadata:{title:'Test'}};
  await assert.rejects(()=>fixtureAdapter({...config,expectedChannelId:''}).publish(input),/youtube_expected_channel_required/);
  await assert.rejects(()=>fixtureAdapter({...config,identityResponse:response(200,{body:{items:[{id:'UC'+'b'.repeat(22)}]}})}).publish(input),/youtube_channel_identity_mismatch/);
  fs.chmodSync(state,0o755);
  await assert.rejects(()=>fixtureAdapter(config).publish(input),/youtube_durable_state_root_not_private/);
  assert.equal(calls,0);
});

test('corrupt preexisting claim blocks a new session after a simulated crash',async(t)=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'clip-youtube-crash-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const file=path.join(root,'master.mp4'),state=path.join(root,'state');
  fs.mkdirSync(state,{mode:0o700});fs.writeFileSync(file,'video');
  const slug='youtube-'+crypto.createHash('sha256').update(JSON.stringify([CHANNEL,digest(file)])).digest('hex');
  fs.writeFileSync(path.join(state,slug+'.json'),'',{mode:0o600});
  let writes=0;
  const adapter=fixtureAdapter({accessToken:'test',verified:true,allowPublish:true,publishStateRoot:state,
    fetchImpl:async()=>{writes++;throw Error('unexpected provider write');}});
  const result=await adapter.publish({mediaPath:file,mediaSha256:digest(file),metadata:{title:'Test'}});
  assert.equal(result.state,'reconciliation_required');
  assert.equal(result.automaticRetryAllowed,false);
  assert.equal(writes,0);
});

test('privacy mismatch or processing incomplete stays held even after upload returns an ID',async(t)=>{
  for(const status of [{privacyStatus:'public',uploadStatus:'processed'},{privacyStatus:'private',uploadStatus:'uploaded'}]){
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'clip-youtube-readback-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const file=path.join(root,'master.mp4'),state=path.join(root,'state');
    fs.mkdirSync(state,{mode:0o700});fs.writeFileSync(file,'video');
    let posts=0;
    const adapter=fixtureAdapter({accessToken:'test',verified:true,allowPublish:true,publishStateRoot:state,
      videoReadback:response(200,{body:{items:[{id:'remote-video',snippet:{channelId:CHANNEL},status}]}}),
      fetchImpl:async(url,init)=>{
        if(init.method==='POST'){posts++;return response(200,{headers:{Location:'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=session'}});}
        return response(201,{body:{id:'remote-video',status:{privacyStatus:'private'}}});
      }});
    const result=await adapter.publish({mediaPath:file,mediaSha256:digest(file),metadata:{title:'Test'}});
    assert.equal(result.state,'reconciliation_required');
    assert.equal(result.remoteId,'remote-video');
    assert.equal(result.automaticRetryAllowed,false);
    assert.equal(posts,1);
  }
});
test('upload session cannot transmit credentials or media to an untrusted host',async(t)=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'clip-youtube-origin-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const file=path.join(root,'master.mp4'),state=path.join(root,'state');
  fs.mkdirSync(state,{mode:0o700});fs.writeFileSync(file,'video');
  let puts=0;
  const adapter=fixtureAdapter({accessToken:'test',verified:true,allowPublish:true,publishStateRoot:state,
    fetchImpl:async(url,init)=>{
      if(init.method==='POST')return response(200,{headers:{Location:'https://www.googleapis.com.example.test/upload/youtube/v3/videos?upload_id=bad'}});
      puts++;throw Error('unexpected media write');
    }});
  const result=await adapter.publish({mediaPath:file,mediaSha256:digest(file),metadata:{title:'Test'}});
  assert.equal(result.state,'reconciliation_required');
  assert.equal(puts,0);
  assert.throws(()=>fixtureAdapter({baseUrl:'https://example.test/upload/youtube/v3/videos'}),/youtube_upload_origin_untrusted/);
});
test('wrong channel on video readback cannot produce a verified receipt',async(t)=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'clip-youtube-readback-channel-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const file=path.join(root,'master.mp4'),state=path.join(root,'state');
  fs.mkdirSync(state,{mode:0o700});fs.writeFileSync(file,'video');
  const adapter=fixtureAdapter({accessToken:'test',verified:true,allowPublish:true,publishStateRoot:state,
    videoReadback:response(200,{body:{items:[{id:'remote-video',snippet:{channelId:'UC'+'b'.repeat(22)},status:{privacyStatus:'private',uploadStatus:'processed'}}]}}),
    fetchImpl:async(url,init)=>init.method==='POST'?response(200,{headers:{Location:'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=session'}}):response(201,{body:{id:'remote-video'}})});
  const result=await adapter.publish({mediaPath:file,mediaSha256:digest(file),metadata:{title:'Test'}});
  assert.equal(result.state,'reconciliation_required');
  assert.equal(result.remoteId,'remote-video');
});

test('held upload reconciliation reads exact prior identity without modifying or resubmitting claim',async(t)=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'clip-youtube-reconcile-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const file=path.join(root,'master.mp4'),state=path.join(root,'state');
  fs.mkdirSync(state,{mode:0o700});fs.writeFileSync(file,'video');
  let writes=0;const input={requestId:'request-1',authorizationRef:'owner:test',mediaPath:file,mediaSha256:digest(file),metadata:{title:'Test'}};
  const config={accessToken:'test',verified:true,allowPublish:true,allowReconcile:true,publishStateRoot:state,
    fetchImpl:async(url,init)=>{writes++;return init.method==='POST'?response(200,{headers:{Location:'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=session'}}):response(201,{body:{id:'remote-video'}});}};
  const video=status=>response(200,{body:{items:[{id:'remote-video',snippet:{channelId:CHANNEL},status}]}});
  const pending=fixtureAdapter({...config,videoReadback:video({privacyStatus:'private',uploadStatus:'uploaded'})});
  assert.equal((await pending.publish(input)).state,'reconciliation_required');
  const claimPath=path.join(state,fs.readdirSync(state)[0]);const original=fs.readFileSync(claimPath,'utf8');
  assert.equal((await pending.reconcile(input)).state,'reconciliation_required');
  const ready=fixtureAdapter({...config,allowPublish:false,videoReadback:video({privacyStatus:'private',uploadStatus:'processed'})});
  const observed=await ready.reconcile(input);
  assert.equal(observed.state,'processed_observed');
  assert.equal(observed.providerReadbackVerified,true);
  assert.equal(observed.claimResolutionRequired,true);
  assert.equal(observed.automaticRetryAllowed,false);
  assert.equal(observed.claimModified,false);
  assert.equal(observed.publicationAuthorityGranted,false);
  await assert.rejects(()=>ready.reconcile({...input,requestId:'different'}),/youtube_reconciliation_claim_mismatch/);
  await assert.rejects(()=>ready.reconcile({...input,metadata:{title:'Test',privacyStatus:'public'}}),/youtube_reconciliation_claim_mismatch/);
  await assert.rejects(()=>fixtureAdapter({...config,allowReconcile:false}).reconcile(input),/youtube_reconciliation_not_authorized/);
  assert.equal(fs.readFileSync(claimPath,'utf8'),original);
  assert.equal(writes,2);
});
test('read-only reconciliation with unknown remote ID never guesses or performs provider calls',async(t)=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'clip-youtube-reconcile-unknown-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const file=path.join(root,'master.mp4'),state=path.join(root,'state');
  fs.mkdirSync(state,{mode:0o700});fs.writeFileSync(file,'video');
  const input={mediaPath:file,mediaSha256:digest(file),metadata:{title:'Test'}};
  const config={accessToken:'test',verified:true,allowPublish:true,allowReconcile:true,publishStateRoot:state,
    fetchImpl:async()=>response(503)};
  const adapter=fixtureAdapter(config);
  assert.equal((await adapter.publish(input)).state,'reconciliation_required');
  const before=fs.readFileSync(path.join(state,fs.readdirSync(state)[0]),'utf8');
  const result=await createYouTubePublisherAdapter({...config,expectedChannelId:CHANNEL,fetchImpl:async()=>{assert.fail('unexpected provider request');}}).reconcile(input);
  assert.equal(result.reason,'youtube_remote_id_unknown');
  assert.equal(result.automaticRetryAllowed,false);
  assert.equal(fs.readFileSync(path.join(state,fs.readdirSync(state)[0]),'utf8'),before);
});
