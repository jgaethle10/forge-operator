import {chromium} from 'playwright';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {openPilot} from '../systemia/founders-arena/living-world-pilot-store.mjs';
import {startLivingWorldPilot} from '../systemia/founders-arena/living-world-pilot-http.mjs';
import {seedDistrictDemo} from '../systemia/founders-arena/district-demo-seed.mjs';
const dir=await mkdtemp(join(tmpdir(),'founders-district-')),out='artifacts/evercraft-worlds-browser';
await mkdir(out,{recursive:true});
let store,server,browser;
const results={fixture:'isolated seeded Earth strategy save; illustrative district geometry'};
try{
 store=openPilot(join(dir,'district.db'),{scenario:'earth'});
 const {invite,focus}=seedDistrictDemo(store);
 server=await startLivingWorldPilot(store);
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(server.origin+'/'+focus);
 await page.waitForFunction(()=>document.querySelector('#district3d').dataset.assets==='3');
 const canvas=page.locator('#district3d');
 const pixels=()=>canvas.evaluate(c=>{const p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let count=0;const colors=new Set();for(let i=0;i<p.length;i+=16){if(p[i]!==21||p[i+1]!==43||p[i+2]!==56)count++;if(colors.size<100)colors.add(p[i]+','+p[i+1]+','+p[i+2])}return {count,colors:colors.size}});
 const first=await pixels();assert.ok(first.count>1000&&first.colors>8,JSON.stringify(first));results.initialPixels=first;
 await page.locator('#districtRight').click();await page.locator('#districtIn').click();
 assert.ok((await pixels()).count>1000);
 await page.locator('#districtReset').click();
 assert.equal(await page.locator('[data-plot="6"]').isDisabled(),true);
 await page.locator('#token').fill(invite.token);await page.locator('#connect').click();
 await page.waitForFunction(()=>!document.querySelector('[data-plot="6"]').disabled);
 // Click the rendered ground center of vacant plot six, not the fallback grid.
 await canvas.scrollIntoViewIfNeeded();const b=await canvas.boundingBox();
 await canvas.click({position:{x:b.width*(360+(0.5-0)*68)/720,y:b.height*(460*.57+(0.5+0)*32)/460}});
 await page.waitForFunction(()=>document.querySelector('[data-plot="6"]').getAttribute('aria-pressed')==='true');
 await page.locator('#road').click();
 await page.waitForFunction(()=>document.querySelector('#district3d').dataset.assets==='4');
 const road=store.inspect().tiles.find(t=>t.q===-18&&t.r===4).district.find(a=>a.kind==='road');
 assert.equal(road.plot,6);results.placedRoad=road;
 await canvas.screenshot({path:join(out,'founders-district.png')});
 await page.reload();await page.waitForFunction(()=>document.querySelector('#district3d').dataset.assets==='4');
 assert.ok((await pixels()).count>1000);assert.deepEqual(errors,[]);
 results.reload='passed';
}finally{
 await browser?.close();await server?.close();store?.close();
 await writeFile(join(out,'founders-district-browser-receipt.json'),JSON.stringify(results,null,2));await rm(dir,{recursive:true,force:true});
}
console.log(JSON.stringify(results));
