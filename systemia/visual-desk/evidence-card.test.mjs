import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {renderEvidenceCard} from './evidence-card.mjs';
const stories=JSON.parse(fs.readFileSync(new URL('./evidence-preview/stories.json',import.meta.url),'utf8'));
for(const story of stories) for(const format of ['feed','square','story']) test(story.id+' '+format,()=>{const a=renderEvidenceCard(story,format);assert.equal(a.manifest.publicationAuthority,false);assert.deepEqual(a.manifest.sourceRefs,story.sourceRefs);assert.equal(a.svg,renderEvidenceCard(story,format).svg);if(format==='feed')assert.equal(a.svg,fs.readFileSync(new URL('./evidence-preview/'+story.id+'.svg',import.meta.url),'utf8'));});
test('rejects missing provenance, unknown evidence and invalid magnitudes',()=>{for(const patch of [{sourceRefs:[]},{state:'unknown'},{rows:[{label:'bad',value:-2},{label:'x',value:1}]},{scaleMax:1}])assert.throws(()=>renderEvidenceCard({...stories[0],...patch}));});
