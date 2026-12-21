import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
const sources = ['systemia/rewards/community-activity.mjs', 'systemia/rewards/community-activity.test.mjs'];
export function rewardsHeartbeatProof({ root, enabled = false, spawn = spawnSync } = {}) {
  const report = { status: 'not_enabled', source_fingerprint: null, proof_executed: false,
    economic_write_authority: false, public_activation: false, outreach_authorized: false,
    real_activity_verified: false, active_merchants_verified: null };
  if (enabled !== true) return report;
  try {
    const hash = createHash('sha256');
    for (const name of sources) {
      const file = join(root, name), stat = lstatSync(file);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 256000) throw Error('unsafe_source');
      hash.update(name + '\0').update(readFileSync(file)).update('\0');
    }
    report.source_fingerprint = 'sha256:' + hash.digest('hex');
    const result = spawn(process.execPath, ['--test', sources[1]], {
      cwd: root, encoding: 'utf8', timeout: 15000, maxBuffer: 65536,
      env: { PATH: process.env.PATH || '/usr/bin:/bin' }
    });
    report.proof_executed = true;
    report.status = result.status === 0 && !result.error ? 'synthetic_proof_passed' : 'synthetic_proof_failed';
  } catch { report.status = 'held_source_or_execution'; }
  return report;
}
