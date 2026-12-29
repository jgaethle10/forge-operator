// Browser proof using Forge CI's existing Playwright installation.
// Only a local synthetic app; no native input, external service, credentials or retained screenshots.
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const files=new Map([['/sandbox.html','text/html'],...['sandbox-model','sandbox-planner','sandbox-visual','sandbox-ui','sandbox-commands','agency-lab-ui','agency-workflow','procedure-continuity'].map(x=>['/'+x+'.mjs','text/javascript'])]);
const server=createServer(async(req,res)=>{
  const type=files.get(req.url);
  if(req.method!=='GET'||!type){res.writeHead(404).end();return;}
  try{const bytes=await readFile(new URL('.'+req.url,import.meta.url));res.writeHead(200,{'content-type':type,'cache-control':'no-store'}).end(bytes);}
  catch{res.writeHead(500).end();}
});
let browser;
const results=[];
try {
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const origin='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({headless:true});
  const decoder=await browser.newPage();
  for(const viewport of [{width:1280,height:800},{width:390,height:844}]){
    const page=await browser.newPage({viewport,deviceScaleFactor:1});
    const errors=[], external=[];
    page.on('pageerror',e=>errors.push(e.name));
    await page.route('**/*',route=>{if(route.request().url().startsWith(origin+'/'))return route.continue();external.push('external_request');return route.abort();});
    const text=async(id,expected)=>{await page.waitForFunction(([id,expected])=>document.getElementById(id)?.textContent===expected,[id,expected],{timeout:7000});};
    const reset=async()=>{await page.goto(origin+'/sandbox.html');await text('state','No active session');await page.locator('#start').click();await text('state','Mock session active');};
    const test=async(name,fn)=>{try{const evidence=await fn();results.push({viewport:viewport.width,name,status:'pass',...(evidence||{})});}catch(e){results.push({viewport:viewport.width,name,status:'fail',error:String(e).slice(0,400)});}};
    await test('manual proposal and apply',async()=>{await reset();await page.locator('#propose').click();await text('proposal','Pending: open');await text('opened','No');await page.locator('#apply').click();await text('opened','Yes');});
    await test('automatic completion',async()=>{await reset();await page.locator('#run').click();await text('finished','Yes');await text('state','No active session');});
    for(const kind of ['stop','takeover','escape','view']){
      await test('interrupt '+kind,async()=>{await reset();await page.locator('#run').click();await text('proposal','Pending: open');if(kind==='escape')await page.keyboard.press('Escape');else await page.locator('#'+kind).click();await page.waitForTimeout(1100);await text('opened','No');await text('proposal','Pending: none');await text('state',kind==='view'?'Mock session active':'No active session');});
    }
    await test('restart invalidates queued action',async()=>{await reset();await page.locator('#run').click();await text('proposal','Pending: open');await page.locator('#start').click();await page.waitForTimeout(1100);await text('opened','No');await text('proposal','Pending: none');await text('state','Mock session active');});
    await test('browser screenshot contains expected marker',async()=>{
      await reset();
      await text('grounding','Synthetic target: open at 56, 38');
      const shot=await page.locator('#fixture').screenshot({type:'png',scale:'css'});
      // Decode actual browser PNG in a separate blank page, not by reading fixture state.
      const observed=await decoder.evaluate(async bytes=>{
        const bitmap=await createImageBitmap(new Blob([new Uint8Array(bytes)],{type:'image/png'}));
        const c=document.createElement('canvas');c.width=bitmap.width;c.height=bitmap.height;const ctx=c.getContext('2d');ctx.drawImage(bitmap,0,0);bitmap.close();
        const {data}=ctx.getImageData(0,0,c.width,c.height);let count=0,minX=c.width,minY=c.height,maxX=-1,maxY=-1;
        for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){const i=(y*c.width+x)*4;if(data[i]===36&&data[i+1]===180&&data[i+2]===91){count++;minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);}}
        return {count,width:c.width,height:c.height,minX,minY,maxX,maxY};
      },Array.from(shot));
      assert.ok(observed.count>100,'marker absent from actual browser screenshot');
      const centerX=(observed.minX+observed.maxX)/2/observed.width;
      const centerY=(observed.minY+observed.maxY)/2/observed.height;
      assert.ok(Math.abs(centerX-56/160)<0.03&&Math.abs(centerY-38/96)<0.03,'marker center mismatch');
      return {png_sha256:createHash('sha256').update(shot).digest('hex'),marker_pixels:observed.count};
    });
    await test('partial transcript interrupts queued action',async()=>{await reset();await page.locator('#command').fill('stop');await page.locator('#run').click();await text('proposal','Pending: open');await page.locator('#partial').click();await text('command-result','Synthetic command: stop');await page.waitForTimeout(1100);await text('opened','No');await text('state','No active session');});
    await test('partial run waits for final transcript',async()=>{await reset();await page.locator('#command').fill('run mock task');await page.locator('#partial').click();await text('command-result','Synthetic command: partial');await page.waitForTimeout(1100);await text('opened','No');await page.locator('#final').click();await text('command-result','Synthetic command: run');await text('finished','Yes');});
    const agencyClick=async(id)=>page.locator('#agency-'+id).click();
    const agencyText=async(id,value)=>text('agency-'+id,value);
    const agencyReset=async()=>{await reset();await agencyClick('start');await agencyText('status','ready');};
    const agencyAdvance=async()=>{await agencyClick('propose');await agencyText('status','proposed');await agencyClick('confirm');await agencyText('status','fixture_outcome_verified');};
    await test('agency complete supervised fixture',async()=>{
      await agencyReset();
      for(let i=0;i<5;i++){await agencyAdvance();await agencyText('count',String(i+1));}
      await agencyClick('propose');await agencyText('status','review_ready');await agencyText('screen','change_review');
      assert.ok(await page.locator('#agency-confirm').isDisabled());
      assert.match(await page.locator('#agency-why').textContent(),/Nothing submitted/);
    });
    await test('agency uncertain outcome prevents next proposal until readback',async()=>{
      await agencyReset();await agencyClick('propose');await agencyClick('fault');
      await agencyText('status','held_outcome_uncertain');await agencyText('count','0');
      assert.ok(await page.locator('#agency-propose').isDisabled());
      await agencyClick('inspect');await agencyText('count','1');await agencyText('screen','account_summary');
      assert.ok(await page.locator('#agency-propose').isEnabled());
    });
    await test('agency takeover and explicit same-request replan preserve trace',async()=>{
      await agencyReset();await agencyAdvance();await agencyClick('stop');
      await agencyClick('human');await agencyText('screen','policy_detail');
      await agencyClick('resume');await agencyText('status','held_checkpoint_changed');
      await agencyClick('reconcile');await agencyText('status','replanned_for_synthetic_review');await agencyText('count','1');
      await agencyClick('propose');await agencyText('status','proposed');
      assert.match(await page.locator('#agency-why').textContent(),/specific vehicle/);
      await agencyClick('confirm');await agencyText('screen','vehicle_detail');await agencyText('count','2');
    });
    await test('agency unresolved outcome blocks restart and Escape preserves uncertainty',async()=>{
      await agencyReset();await agencyClick('propose');await agencyClick('fault');
      assert.ok(await page.locator('#agency-start').isDisabled());
      await page.keyboard.press('Escape');await agencyText('status','outcome_uncertain');
      assert.ok(await page.locator('#agency-start').isDisabled());
      await agencyClick('inspect');await agencyText('count','1');
      assert.ok(await page.locator('#agency-propose').isDisabled());
      assert.ok(await page.locator('#agency-start').isEnabled());
    });
    await test('agency Escape invalidates an unconfirmed proposal',async()=>{
      await agencyReset();await agencyClick('propose');await page.keyboard.press('Escape');
      await agencyText('status','stopped');await agencyText('count','0');
      assert.ok(await page.locator('#agency-confirm').isDisabled());
    });
    await test('layout and isolation',async()=>{await reset();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);assert.deepEqual(external,[]);});
    await page.close();
  }
  await decoder.close();
  const passed=results.filter(r=>r.status==='pass').length;
  console.log(JSON.stringify({schema:'evercraft.live-control.synthetic-browser-proof.v1',revision:process.env.GITHUB_SHA||null,browser:browser.version(),passed,total:results.length,results},null,2));
  if(passed!==32||results.length!==32)process.exitCode=1;
} catch(e){console.error(JSON.stringify({status:'blocked_or_failed',error:String(e).slice(0,500),results}));process.exitCode=2;}
finally{if(browser)await browser.close();if(server.listening)await new Promise(resolve=>server.close(resolve));}
