import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {runScienceHazardWatch,SOURCES} from './science-hazard-watch.mjs';
async function run(quakes,volcanoes){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hazard-shape-'));
  try{return await runScienceHazardWatch({outDir:dir,now:new Date('2026-12-04T00:00:00Z'),fetcher:async url=>({ok:true,json:async()=>url===SOURCES.earthquakes?quakes:url===SOURCES.volcanoes?volcanoes:{esearchresult:{count:'0',idlist:[]}}})});}
  finally{fs.rmSync(dir,{recursive:true,force:true});}
}
test('unknown payloads produce holds, not zero counts',async()=>{const r=await run({},{});assert.equal(r.snapshot.counts.held,2);assert.equal(r.report.lanes.earthquakes.count,undefined);assert.equal(r.report.lanes.volcanoes.elevated_count,undefined);});
test('explicit empty arrays remain distinguishable from holds',async()=>{const r=await run({features:[]},[]);assert.equal(r.snapshot.counts.held,0);assert.equal(r.report.lanes.earthquakes.count,0);assert.equal(r.report.lanes.volcanoes.elevated_count,0);});
test('unknown magnitude is null, not zero',async()=>{const r=await run({features:[{id:'fixture',properties:{mag:null,time:1}}]},[]);assert.equal(r.report.lanes.earthquakes.max_magnitude,null);assert.equal(r.report.lanes.earthquakes.newest[0].magnitude,null);});
test('valid observed event and volcano retain counts',async()=>{const r=await run({features:[{id:'fixture',properties:{mag:4.7,time:1}}]},[{volcanoName:'Fixture'}]);assert.equal(r.snapshot.counts.held,0);assert.equal(r.report.lanes.earthquakes.significant_count,1);assert.equal(r.report.lanes.volcanoes.elevated_count,1);});
