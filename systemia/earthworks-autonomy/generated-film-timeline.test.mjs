import test from 'node:test';
import assert from 'node:assert/strict';
import {buildWorksiteFilm} from './generated-film-timeline.mjs';
test('deterministic complete modeled material loop with honest evidence labels',()=>{
 const a=buildWorksiteFilm(),b=buildWorksiteFilm();
 assert.deepEqual(a,b);assert.equal(a.frames.length,121);
 assert.equal(a.completeModeledLoop,true);
 assert.equal(a.frames.at(-1).modeled.cyclesCompleted,3);
 assert.equal(a.frames.at(-1).modeled.tonsMoved,54);
 assert.equal(a.actualFootage,false);assert.equal(a.renderedVideo,false);
 assert.equal(a.physicalControlAuthorized,false);
 assert.equal(a.publicationAuthorized,false);
});
test('short film does not claim full loop; invalid budget rejected',()=>{
 assert.equal(buildWorksiteFilm({seconds:10}).completeModeledLoop,false);
 for(const options of [{seconds:0},{seconds:601},{seconds:NaN},{stepSeconds:2}])assert.throws(()=>buildWorksiteFilm(options),/budget/);
});
