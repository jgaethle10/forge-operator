import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { buildStandaloneSite, validateYtpPublicPage } from '../systemia/ytp/package-static-release.mjs';

const root = path.resolve(import.meta.dirname, '..');
const canonicalSource = fs.readFileSync(path.join(root, 'public/ytp/index.html'), 'utf8');

test('YTP public source passes conservative stand-alone release requirements', () => {
  assert.equal(validateYtpPublicPage(canonicalSource), true);
});

test('standalone release makes a real root index with matching checksum and no sensitive flows', (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ytp-bundle-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const out = path.join(temp, 'site');
  const result = buildStandaloneSite(out);
  assert.equal(result.destination, out);
  assert.deepEqual(fs.readdirSync(out).sort(), ['index.html', 'release-manifest.json']);
  assert.equal(fs.readFileSync(path.join(out, 'index.html'), 'utf8'), canonicalSource);
  const manifest = JSON.parse(fs.readFileSync(path.join(out, 'release-manifest.json'), 'utf8'));
  assert.equal(manifest.entrypoint, 'index.html');
  assert.equal(manifest.sourceSha256, createHash('sha256').update(canonicalSource).digest('hex'));
  assert.equal(manifest.consentedClientIntake, false);
  assert.equal(manifest.verifiedDirectoryLive, false);
  assert.equal(manifest.partnerRoutingLive, false);
  assert.throws(() => buildStandaloneSite(out), /already exists/);
});

test('release rejects forms, legacy brand, false partner claim, and absolute/external assets', () => {
  for (const unsafe of ['<form action="/send">', '<script src="https://evil.invalid/a.js"></script>', 'Distler', 'BBSI', '<img src="/logo.png">', '<iframe src="https://other.invalid/">', 'Base44']) {
    assert.throws(() => validateYtpPublicPage(canonicalSource + unsafe), /reference|surface|dependency|link/);
  }
});
