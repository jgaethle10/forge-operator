import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import os from 'node:os';

// Read-only collision check for the canonical installer's default paths.
// Absence is not authorization to install; custom paths and services need review.
export function inspectDefaultPaths(home, stat = fs.lstatSync) {
  if (typeof home !== 'string' || !path.isAbsolute(home) || path.resolve(home) !== home || home === '/') {
    throw new Error('explicit_normalized_nonroot_home_required');
  }
  const targets = [
    '.local/share/evercraft/forge-operator',
    '.local/state/evercraft/organism',
    '.config/evercraft',
    '.config/systemd/user/evercraft-local-organism.service',
    '.config/systemd/user/evercraft-local-organism-health.service',
    '.config/systemd/user/evercraft-local-organism-health.timer'
  ];
  const checks = targets.map(relative => {
    let cursor = home;
    const parts = relative.split('/');
    try {
      const root = stat(cursor);
      if (!root.isDirectory() || root.isSymbolicLink()) return {relative,status:'blocked_home_type'};
      for (const [index,part] of parts.entries()) {
        cursor = path.join(cursor,part);
        let info;
        try { info = stat(cursor); }
        catch (error) {
          if (error.code === 'ENOENT') return {relative,status:'absent'};
          throw error;
        }
        if (info.isSymbolicLink()) return {relative,status:'blocked_symlink'};
        if (index === parts.length-1) return {relative,status:'existing_target'};
        if (!info.isDirectory()) return {relative,status:'blocked_parent_type'};
      }
    } catch { return {relative,status:'unreadable'}; }
    return {relative,status:'unreadable'};
  });
  return {schema:'evercraft.sovereign-ai.install-guard.r0',checks,collisionFree:checks.every(c=>c.status==='absent'),installAuthorized:false,limitations:['default paths only','no systemd state inspection','no race protection','not an installer']};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = inspectDefaultPaths(os.homedir());
  console.log(JSON.stringify(report,null,2));
  process.exitCode = report.collisionFree ? 0 : 1;
}
