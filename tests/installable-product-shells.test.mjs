import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const products=[
  {
    name:'EverNest Atlas',
    root:'public/apps/evernest-atlas',
    html:'public/apps/evernest-atlas/index.html',
    cache:'evernest-atlas-v1'
  },
  {
    name:'Infinite Classroom',
    root:'public/apps/infinite-classroom/play',
    html:'public/apps/infinite-classroom/play/index.html',
    cache:'infinite-classroom-play-v1'
  }
];

for(const product of products){
  test(product.name+' has an owned installable offline shell',()=>{
    const html=fs.readFileSync(product.html,'utf8');
    const manifest=JSON.parse(fs.readFileSync(product.root+'/manifest.webmanifest','utf8'));
    const worker=fs.readFileSync(product.root+'/sw.js','utf8');
    const icon=fs.readFileSync(product.root+'/icon.svg','utf8');

    assert.match(html,/rel="manifest" href="\.\/manifest\.webmanifest"/);
    assert.match(html,/navigator\.serviceWorker\.register\('\.\/sw\.js'\)/);
    assert.equal(manifest.display,'standalone');
    assert.equal(manifest.scope,'./');
    assert.equal(manifest.start_url,'./');
    assert.equal(manifest.icons[0].src,'./icon.svg');
    assert.match(worker,new RegExp(product.cache));
    assert.match(worker,/cache\.addAll\(SHELL\)/);
    assert.match(worker,/caches\.match\('\.\/index\.html'\)/);
    assert.doesNotMatch(worker,/analytics|telemetry|fetch\([^e]/i);
    assert.match(icon,/viewBox="0 0 512 512"/);
  });
}
