// Disposable Chromium CDP pipe, no browser dependency installation or TCP debugging.
// Caller must supply a loopback-only network namespace and a trusted local executable.
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';

export async function openVisualBrowser({binary,profile}){
 if(!path.isAbsolute(binary)||!fs.statSync(binary).isFile())throw Error('browser_binary_required');
 fs.accessSync(binary,fs.constants.X_OK);
 fs.mkdirSync(profile,{mode:0o700});
 const child=spawn(binary,['--headless','--remote-debugging-pipe','--no-first-run','--no-default-browser-check',
  '--disable-background-networking','--disable-sync','--disable-extensions','--disable-gpu','--disable-dev-shm-usage',
  '--user-data-dir='+profile,'about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe'],detached:true});
 let id=0,buffer=Buffer.alloc(0),dead=false,closed=false;
 const pending=new Map(),requests=new Map(),failures=[];
 let observedSession;
 const fail=()=>{
  dead=true;
  for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('browser_pipe_closed'));}
  pending.clear();
 };
 child.on('error',fail);child.on('exit',fail);child.stdio[3].on('error',fail);child.stdio[4].on('error',fail);
 child.stdio[4].on('data',chunk=>{
  if(dead)return;
  buffer=Buffer.concat([buffer,chunk]);
  if(buffer.length>4*1024*1024){fail();return;}
  let i;
  while((i=buffer.indexOf(0))>=0){
   const raw=buffer.subarray(0,i);buffer=buffer.subarray(i+1);
   let m;try{m=JSON.parse(raw.toString('utf8'));}catch{fail();return;}
   if(m.sessionId===observedSession&&observedSession){
    const v=m.params||{};
    if(m.method==='Network.requestWillBeSent'&&requests.size<512)requests.set(v.requestId,v.request?.url);
    if(m.method==='Network.loadingFailed'&&failures.length<128)failures.push({url:requests.get(v.requestId),blockedReason:v.blockedReason||null,errorText:v.errorText||null});
   }
   const p=pending.get(m.id);if(!p)continue;
   pending.delete(m.id);clearTimeout(p.timer);
   if(m.error)p.reject(Error('browser_protocol_failed'));else p.resolve(m.result||{});
  }
 });
 function send(method,params={},sessionId){
  if(dead)return Promise.reject(Error('browser_pipe_closed'));
  return new Promise((resolve,reject)=>{
   const n=++id,timer=setTimeout(()=>{pending.delete(n);reject(Error('browser_protocol_timeout'));},10000);
   pending.set(n,{resolve,reject,timer});
   child.stdio[3].write(JSON.stringify({id:n,method,params,...(sessionId?{sessionId}:{})})+'\0');
  });
 }
 async function close(){
  if(closed)return;closed=true;
  // A fresh detached browser process group, never an existing browser.
  if(child.pid){try{process.kill(-child.pid,'SIGTERM');}catch{}}
  for(let i=0;i<20&&!dead;i++)await delay(100);
  if(child.pid){try{process.kill(-child.pid,'SIGKILL');}catch{}}
  fail();child.stdio[3].destroy();child.stdio[4].destroy();
 }
 try{
  const info=await send('Browser.getVersion');
  if(!/Chrome|Chromium/.test(info.product||''))throw Error('chromium_required');
  const {targetId}=await send('Target.createTarget',{url:'about:blank'});
  const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
  observedSession=sessionId;
  const call=(method,params={})=>send(method,params,sessionId);
  await call('Page.enable');await call('Runtime.enable');await call('Network.enable');
  await call('Network.setCacheDisabled',{cacheDisabled:true});
  async function evaluate(expression){
   const r=await call('Runtime.evaluate',{expression,returnByValue:true});
   if(r.exceptionDetails)throw Error('browser_evaluation_failed');
   return r.result?.value;
  }
  async function waitFor(expression){
   for(let i=0;i<60;i++){
    try{if(await evaluate(expression))return;}catch{}
    await delay(100);
   }
   throw Error('browser_render_timeout');
  }
  return {async navigate(url){
   const result=await call('Page.navigate',{url});
   if(result.errorText)throw Error('browser_navigation_failed');
   await waitFor('location.href === '+JSON.stringify(url)+' && document.readyState === "complete"');
  },evaluate,waitFor,close,
  async configureMotionViewport(){await call('Emulation.setDeviceMetricsOverride',{width:1080,height:1920,deviceScaleFactor:1,mobile:false});},
  async synchronizeMotionPaint(){
   // Fixed layout flush and two animation-frame opportunities, not an assertion
   // that a compositor surface is current. The capture gate verifies that separately.
   await call('Page.bringToFront');
   const r=await call('Runtime.evaluate',{expression:"(async()=>{await document.fonts.ready; document.getElementById('stage').getBoundingClientRect(); await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))); return true;})()",awaitPromise:true,returnByValue:true});
   if(r.exceptionDetails||r.result?.value!==true)throw Error('paint_barrier_failed');
  },
  async captureMotionFrame(){
   const r=await call('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false,clip:{x:0,y:0,width:1080,height:1920,scale:0.5}});
   if(typeof r.data!=='string'||r.data.length>3500000)throw Error('frame_capture_budget');
   const b=Buffer.from(r.data,'base64');
   if(b.toString('base64')!==r.data||b.length<33||!b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))||b.toString('ascii',12,16)!=='IHDR'||b.readUInt32BE(16)!==540||b.readUInt32BE(20)!==960)throw Error('frame_capture_invalid');
   return b;
  },
  clearNetworkObservations(){requests.clear();failures.length=0;},networkFailures(url){return failures.filter(f=>f.url===url).map(({blockedReason,errorText})=>({blockedReason,errorText}));}};
 }catch(e){await close();throw e;}
}
