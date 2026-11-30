import {chromium} from 'playwright';
import {mkdir,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {regionalPreview} from '../systemia/founders-arena/regional-preview.mjs';
import {smoothRegionalPreview} from '../systemia/founders-arena/regional-preview-v2.mjs';
const grid={schema:'evercraft.founders-arena.regional-relief.v1',rows:41,cols:91,lat0:46+1/120,lon0:-124+1/120,stepDegrees:.1,elevations:Array.from({length:3731},(_,i)=>Math.round(1300*Math.sin(i%91/11)*Math.cos(Math.floor(i/91)/7)+700))};
const sha='a'.repeat(64),dir=await mkdtemp(join(tmpdir(),'terrain-qa-')),out='artifacts/evercraft-worlds-browser';
await mkdir(out,{recursive:true});
const cpu=join(dir,'pacific-northwest-3d-v3.html'),gpu=join(dir,'pacific-northwest-gpu-v3.html');
await writeFile(cpu,regionalPreview(grid,sha));await writeFile(gpu,smoothRegionalPreview(grid,sha));
const results={fixture:'synthetic elevation fixture, not NOAA capture'};
try{
 const browser=await chromium.launch({headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
 const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(pathToFileURL(cpu).href);
 const count=await page.locator('#terrain').evaluate(c=>{const p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;const colors=new Set();for(let i=0;i<p.length;i+=16){if(p[i]!==12||p[i+1]!==27||p[i+2]!==41)n++;if(colors.size<100)colors.add(p[i]+','+p[i+1]+','+p[i+2])}return {n,colors:colors.size}});
 assert.ok(count.n>1000&&count.colors>5,JSON.stringify(count));results.cpu=count;
 await page.screenshot({path:join(out,'terrain-cpu.png')});
 await page.goto(pathToFileURL(gpu).href);
 assert.equal(await page.locator('#map').getAttribute('data-rendered'),'true',await page.locator('#status').textContent());
 await page.screenshot({path:join(out,'terrain-gpu.png')});results.gpu='nonblank pixel proof';
 assert.deepEqual(errors,[]);
 const fallback=await browser.newPage();
 await fallback.addInitScript(()=>{const orig=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(kind,...args){return kind==='webgl2'?null:orig.call(this,kind,...args)}});
 await fallback.goto(pathToFileURL(gpu).href);
 assert.match(await fallback.locator('#status').textContent(),/GPU unavailable/);
 await fallback.locator('#fallback').click();
 await fallback.locator('#terrain').waitFor();results.fallback='CPU navigation passed';
 }finally{await browser.close()}
}finally{await writeFile(join(out,'terrain-browser-receipt.json'),JSON.stringify(results,null,2));await rm(dir,{recursive:true,force:true})}
console.log(JSON.stringify(results));
