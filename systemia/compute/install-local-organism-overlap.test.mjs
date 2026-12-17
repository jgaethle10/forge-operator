import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const installer = fileURLToPath(new URL('./install-local-organism-user.sh', import.meta.url));

for (const kind of ['same', 'descendant', 'ancestor', 'symlink']) {
  test('local organism installer refuses overlapping trees: ' + kind, () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'organism-install-guard-'));
    try {
      const source = path.join(tmp, 'source');
      const home = path.join(tmp, 'home');
      const fixture = path.join(source, 'systemia', 'compute', 'install-local-organism-user.sh');
      fs.mkdirSync(path.dirname(fixture), { recursive: true });
      fs.mkdirSync(home);
      fs.copyFileSync(installer, fixture);
      const marker = path.join(source, 'keep.txt');
      fs.writeFileSync(marker, 'preserve');
      const alias = path.join(tmp, 'alias');
      fs.symlinkSync(source, alias, 'dir');
      const install = { same: source, descendant: path.join(source, 'dest'), ancestor: tmp, symlink: alias }[kind];
      const state = path.join(tmp, 'state');
      const result = spawnSync('bash', [fixture], {
        env: { ...process.env, HOME: home, EVERCRAFT_USER_INSTALL_ROOT: install, EVERCRAFT_LOCAL_ORGANISM_ROOT: state },
        encoding: 'utf8', timeout: 5000,
      });
      assert.equal(result.status, 7, result.stderr);
      assert.match(result.stderr, /Refusing overlapping source and install trees/);
      assert.equal(fs.readFileSync(marker, 'utf8'), 'preserve');
      assert.equal(fs.existsSync(state), false);
      assert.equal(fs.existsSync(path.join(home, '.config')), false);
      assert.equal(fs.existsSync(fixture), true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
}
