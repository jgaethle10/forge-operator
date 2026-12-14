import assert from 'node:assert/strict';
import { runWorldForgeWebGpuPlanConformance } from './webgpu-reference-frame.mjs';

const bundlePath=String(process.env.EVERCRAFT_WORLD_FORGE_WEBGPU_BUNDLE||'').trim();
if(!bundlePath) throw new Error('EVERCRAFT_WORLD_FORGE_WEBGPU_BUNDLE_required');

const receipt=await runWorldForgeWebGpuPlanConformance({
  repoRoot:process.env.GITHUB_WORKSPACE||undefined,
  sourceDir:process.cwd(),
  stateDir:String(process.env.EVERCRAFT_NATIVE_BROWSER_STATE_DIR||'').trim()||null,
  bundlePath,
});
assert.equal(receipt.schema,'evercraft.fallen.world-forge-webgpu-pixel-conformance.v1');
assert.equal(receipt.status,'verified');
assert.equal(receipt.pixel_verified,true);
assert.equal(receipt.texture_sampling_verified,true);
assert.ok(receipt.draw_count>0);
assert.ok(receipt.covered_pixel_count>0);
assert.match(receipt.render_plan_digest,/^[a-f0-9]{64}$/);
assert.match(receipt.receipt_hash,/^sha256:[a-f0-9]{64}$/);
process.stdout.write(JSON.stringify(receipt,null,2)+'\\n');
