#!/usr/bin/env node
/**
 * Produce a self-contained YTP website rooted at /, independent of
 * Evercraft's /forge-operator/ GitHub Pages project.
 * No DNS, external service, email, billing or publishing operations.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '../..');
const SOURCE = path.join(ROOT, 'public/ytp/index.html');
const DEFAULT_DEST = path.join(ROOT, '_ytp_release');

export function validateYtpPublicPage(html) {
  if (typeof html !== 'string' || html.length < 1000) throw Error('YTP source absent or unexpectedly small');
  const required = [
    '<title>Yakima Tax Pros | Local tax professionals, easier to find</title>',
    'directory and referral service are not yet accepting requests',
    'Please do not submit personal tax information here',
  ];
  for (const marker of required) {
    if (!html.includes(marker)) throw Error('Missing required YTP public-release claim');
  }
  // No passive collection, unsafe external runtime dependencies, or unverifiable partner claims.
  if (/distler|base44|bbsi/i.test(html)) throw Error('Legacy platform or unapproved partner reference');
  if (/<\s*(?:form|input|textarea|script|iframe|object|embed)\b/i.test(html)) throw Error('Unapproved interactive/data collection surface');
  if (/\b(?:src|href)\s*=\s*["'](?:https?:\/\/|\/\/)/i.test(html)) throw Error('External browser runtime dependency');
  if (/\b(?:src|href)\s*=\s*["']\/(?!\/)/i.test(html)) throw Error('Root-absolute asset link incompatible with portable hosting');
  if (/<meta\b[^>]*name=["']robots["'][^>]*noindex/i.test(html)) throw Error('Staging-only noindex in public release');
  return true;
}

export function buildStandaloneSite(destination = DEFAULT_DEST, source = SOURCE) {
  const html = fs.readFileSync(source, 'utf8');
  validateYtpPublicPage(html);
  const target = path.resolve(destination);
  // Fail closed instead of removing existing deployment artifacts or unrelated data.
  if (fs.existsSync(target)) throw Error('Destination already exists; select a new empty directory');
  fs.mkdirSync(target, { recursive: true, mode: 0o700 });
  const digest = createHash('sha256').update(html).digest('hex');
  fs.writeFileSync(path.join(target, 'index.html'), html, { flag: 'wx', mode: 0o644 });
  const manifest = {
    product: 'yakima-tax-pros',
    releaseType: 'static-prelaunch-only',
    entrypoint: 'index.html',
    sourcePath: 'public/ytp/index.html',
    sourceSha256: digest,
    consentedClientIntake: false,
    verifiedDirectoryLive: false,
    partnerRoutingLive: false,
  };
  fs.writeFileSync(path.join(target, 'release-manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx', mode: 0o644 });
  return { destination: target, manifest };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const { destination, manifest } = buildStandaloneSite(process.argv[2] || DEFAULT_DEST);
  process.stdout.write(JSON.stringify({ status: 'STANDALONE_READY_NOT_PUBLISHED', path: destination, sha256: manifest.sourceSha256 }) + '\n');
}
