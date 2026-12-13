import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertNativePng,targetFor} from './capture-studio-real-ui-footage.mjs';
function header(w,h){const b=Buffer.alloc(33);Buffer.from([137,80,78,71,13,10,26,10]).copy(b);b.writeUInt32BE(13,8);b.write('IHDR',12);b.writeUInt32BE(w,16);b.writeUInt32BE(h,20);return b;}
test('native portrait PNG header passes (header only, not pixel evidence)',()=>assert.doesNotThrow(()=>assertNativePng(header(1080,1920))));
test('CSS-sized and tiny or reversed geometry are rejected',()=>{for(const [w,h] of [[360,640],[90,160],[1920,1080]])assert.throws(()=>assertNativePng(header(w,h)),/native_device_frame_geometry_invalid/);});
test('invalid PNG signature, header and truncated input rejected',()=>{const b=header(1080,1920);b[0]=0;assert.throws(()=>assertNativePng(b));assert.throws(()=>assertNativePng(Buffer.alloc(2)));const c=header(1080,1920);c.write('IDAT',12);assert.throws(()=>assertNativePng(c));});
test('only exact approved first-party product targets resolve',()=>{assert.equal(targetFor('website-audit').url,'https://fabric.systemiacommandcenters.com/offers/website-audit');assert.equal(targetFor('studio').url,'https://jgaethle10.github.io/forge-operator/commercial-studio/');for(const key of ['constructor','__proto__','https://example.com',''])assert.throws(()=>targetFor(key),/unknown_capture_target/);});
test('each target maps four editorial anchor samples, distinct output file',()=>{const a=targetFor('studio'),b=targetFor('website-audit');for(const t of [a,b]){assert.equal(t.anchors.length,4);assert.equal(t.labels.length,4);assert.equal(new Set(t.labels).size,4);}assert.notEqual(a.name,b.name);});
