#!/usr/bin/env node
// First-party source acquisition only. Never a finished commercial or publication approval.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

const TARGETS=Object.freeze({
  studio:{url:'https://jgaethle10.github.io/forge-operator/commercial-studio/',
    terms:['$50 commercial','30-second social video','Send my commercial brief'],
    anchors:[null,'#intro-offer','#work','#studio-request'],
    name:'evercraft-studio-actual-site-visual-source_1080x1920.mp4',
    labels:['01_hero.png','02_scoped_pilot.png','03_our_own_product_proof.png','04_consent_inquiry.png']},
  'website-audit':{url:'https://fabric.systemiacommandcenters.com/offers/website-audit',
    terms:['$49','Quick Win Audit','five prioritized fixes'],
    anchors:[null,'.offer-price','.offer-hero .offer-panel, .offer-hero form','.offer-grid'],
    name:'website-audit-actual-site-visual-source_1080x1920.mp4',
    labels:['01_hero.png','02_price.png','03_actual_inquiry_or_checkout_state.png','04_offer_details.png']}
});
const FPS=24, WIDTH=1080, HEIGHT=1920;
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
export function targetFor(key){
  if(!Object.hasOwn(TARGETS,key))throw Error('unknown_capture_target');
  return TARGETS[key];
}
export function assertNativePng(bytes){
  if(bytes.length<33||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||
     bytes.toString('ascii',12,16)!=='IHDR'||bytes.readUInt32BE(16)!==WIDTH||
     bytes.readUInt32BE(20)!==HEIGHT)throw Error('native_device_frame_geometry_invalid');
}
function command(bin,args){
  const proc=spawnSync(bin,args,{encoding:'utf8',maxBuffer:8*1024*1024,timeout:160000});
  if(proc.error||proc.status!==0)throw Error(bin+'_failed:'+String(proc.stderr||proc.error||'').slice(-700));
  return String(proc.stdout||'');
}
async function run(){
  const target=targetFor(process.env.FALLEN_SITE_CAPTURE_TARGET||'studio');
  const out=path.resolve(process.env.FALLEN_SITE_CAPTURE_DIR||'/tmp/fallen-real-site-capture');
  fs.mkdirSync(out,{recursive:true});
  const video=path.join(out,target.name),receipt=path.join(out,'real-ui-footage-receipt.json');
  if([video,receipt,...target.labels.map(x=>path.join(out,x))].some(x=>fs.existsSync(x)))throw Error('capture_output_already_exists_use_fresh_directory');
  const frames=fs.mkdtempSync(path.join(os.tmpdir(),'fallen-native-frames-'));
  const {chromium}=await import('playwright');
  let browser,context;
  const blocked=[],errors=[],rows=[],samples=[];
  let completed=false;
  try{
    browser=await chromium.launch({headless:true,args:['--disable-dev-shm-usage']});
    context=await browser.newContext({viewport:{width:360,height:640},deviceScaleFactor:3,
      isMobile:true,hasTouch:true,locale:'en-US',colorScheme:'dark',reducedMotion:'reduce',
      serviceWorkers:'block',acceptDownloads:false});
    const origin=new URL(target.url).origin;
    await context.route('**/*',route=>{
      const req=route.request(),url=new URL(req.url());
      if(!['GET','HEAD'].includes(req.method())||url.origin!==origin){
        blocked.push({method:req.method(),origin:url.origin});return route.abort();
      }return route.continue();
    });
    const page=await context.newPage();
    page.on('pageerror',error=>errors.push(String(error.message||error).slice(0,160)));
    const response=await page.goto(target.url,{waitUntil:'domcontentloaded',timeout:30000});
    if(response?.status()!==200||page.url()!==target.url)throw Error('live_owned_page_not_verified');
    const documentSha256=sha(await response.body());
    const txt=await page.locator('body').innerText();
    if(!target.terms.every(term=>txt.toLowerCase().includes(term.toLowerCase())))throw Error('current_owned_offer_not_visible');
    await page.evaluate(()=>document.fonts.ready);
    const metrics=await page.evaluate(()=>({w:innerWidth,h:innerHeight,dpr:devicePixelRatio,
      maxScroll:Math.max(0,document.documentElement.scrollHeight-innerHeight),
      overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth)}));
    if(metrics.w!==360||metrics.h!==640||metrics.dpr!==3||metrics.overflow>0)throw Error('native_mobile_viewport_invalid');
    for(let scene=0;scene<target.anchors.length;scene++){
      const anchor=target.anchors[scene];
      const from=await page.evaluate(()=>scrollY);
      const to=anchor?await page.locator(anchor).first().evaluate(el=>Math.max(0,Math.min(
        document.documentElement.scrollHeight-innerHeight,el.getBoundingClientRect().top+scrollY-65))):0;
      for(let frame=0;frame<84;frame++){
        const t=Math.min(1,frame/35),smooth=t*t*(3-2*t),y=Math.round(from+(to-from)*smooth);
        await page.evaluate(v=>window.scrollTo({top:v,behavior:'instant'}),y);
        const bytes=await page.screenshot({scale:'device',animations:'disabled',timeout:15000});
        assertNativePng(bytes);
        const n=rows.length,file=path.join(frames,String(n).padStart(5,'0')+'.png');
        fs.writeFileSync(file,bytes);rows.push({frame:n,scene,scrollY:await page.evaluate(()=>scrollY),sha256:sha(bytes)});
        if(frame===83)samples.push({name:target.labels[scene],file,sha256:sha(bytes)});
      }
    }
    if(blocked.length||errors.length)throw Error('source_page_resource_or_script_hold');
    if(new Set(rows.map(x=>x.sha256)).size<12)throw Error('insufficient_distinct_source_frames');
    command('ffmpeg',['-nostdin','-v','error','-framerate',String(FPS),'-i',path.join(frames,'%05d.png'),
      '-c:v','libx264','-preset','fast','-crf','15','-vf','setsar=1','-pix_fmt','yuv420p','-an','-movflags','+faststart',video]);
    const probe=JSON.parse(command('ffprobe',['-v','error','-show_streams','-show_format','-of','json',video]));
    const v=probe.streams.filter(x=>x.codec_type==='video');
    if(v.length!==1||v[0].width!==WIDTH||v[0].height!==HEIGHT||v[0].sample_aspect_ratio!=='1:1'||
      v[0].avg_frame_rate!==FPS+'/1'||Number(v[0].nb_frames)!==rows.length||
      Math.abs(Number(probe.format.duration)-rows.length/FPS)>0.06)throw Error('encoded_native_geometry_or_count_invalid');
    command('ffmpeg',['-nostdin','-v','error','-xerror','-i',video,'-f','null','-']);
    for(const s of samples)fs.copyFileSync(s.file,path.join(out,s.name),fs.constants.COPYFILE_EXCL);
    const proof={schema:'evercraft.fallen.real-public-ui-source.v1',capture_method:'native_device_png_frames_no_resample',
      evidence_class:'observed_public_first_party_offer_source_only',url:target.url,observed_at:new Date().toISOString(),
      page_verified:true,documentSha256,path:video,sha256:sha(fs.readFileSync(video)),duration_seconds:rows.length/FPS,
      width:WIDTH,height:HEIGHT,fps:FPS,source_type:'real_browser_pixels',scene_count:target.anchors.length,frames:rows,
      screenshots:samples.map(({name,sha256})=>({name,sha256})),silent:true,scale_filter_applied:false,
      source_viewport:metrics,full_decode_pass:true,blocked_requests:blocked,page_errors:errors,
      customer_video:false,client_portfolio_approved:false,paid_campaign_authorized:false,actual_checkout_verified:false,
      release_state:'REJECTED_FOR_PAID_PORTFOLIO_UNTIL_OWNER_CREATIVE_REVIEW',
      limitations:['Source capture only; no audio or finished commercial','Independent rights, creative review and buyer door checks required']};
    fs.writeFileSync(receipt,JSON.stringify(proof,null,2)+'\n',{flag:'wx'});
    completed=true;console.log(JSON.stringify({file:video,receipt,sha256:proof.sha256,duration:proof.duration_seconds,release:proof.release_state}));
  }finally{
    await context?.close().catch(()=>{});await browser?.close().catch(()=>{});
    fs.rmSync(frames,{recursive:true,force:true});
    if(!completed){fs.rmSync(video,{force:true});for(const name of target.labels)fs.rmSync(path.join(out,name),{force:true});}
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  run().catch(e=>{console.error('HOLD: '+String(e?.message||e));process.exitCode=1;});
}
