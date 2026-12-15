#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const npmVersion = spawnSync('npm', ['--version'], { encoding: 'utf8' });
const [npmMajor, npmMinor, npmPatch] = npmVersion.stdout.trim().split('.').map(Number);
if (npmVersion.status !== 0 || !(npmMajor > 11 || (npmMajor === 11 && (npmMinor > 5 || (npmMinor === 5 && npmPatch >= 1))))) throw new Error('Trusted publishing requires npm >= 11.5.1');
const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
const tag = process.env.GITHUB_REF_NAME?.replace(/^v/, '');
if (tag !== version) throw new Error(`Release tag ${tag} does not match package version ${version}`);
const tarball = resolve(`dist/insum-render-kit-${version}.tgz`);
const integrity = `sha512-${createHash('sha512').update(readFileSync(tarball)).digest('base64')}`;
const registry = await fetch(`https://registry.npmjs.org/@insum%2frender-kit/${encodeURIComponent(version)}`, { redirect: 'error' });
if (registry.status === 200) {
  const published = await registry.json();
  if (published.dist?.integrity !== integrity) throw new Error('Published package differs from the verified tarball');
  console.log('Identical version already published');
} else if (registry.status === 404) {
  const result = spawnSync('npm', ['publish', tarball, '--access', 'public', '--ignore-scripts'], { stdio: 'inherit' });
  if (result.status !== 0) throw new Error('npm publish failed');
} else {
  throw new Error(`Registry lookup failed: ${registry.status}`);
}
const manifest = JSON.parse(readFileSync('dist/export-node-kit/MANIFEST.json', 'utf8'));
let response;
for (let attempt = 0; attempt < 12; attempt++) {
  response = await fetch(manifest.stylesheet.url, { redirect: 'manual' });
  if (response.status === 200) break;
  await new Promise((resolve) => setTimeout(resolve, 10000));
}
if (response.status !== 200 || !/^text\/css\b/i.test(response.headers.get('content-type') ?? '') ||
    response.headers.get('access-control-allow-origin') !== '*' ||
    !/\bimmutable\b/i.test(response.headers.get('cache-control') ?? '') ||
    Number((response.headers.get('cache-control') ?? '').match(/(?:^|,)\s*max-age=(\d+)/i)?.[1] ?? 0) < 31536000) {
  throw new Error('CDN response failed status, MIME, CORS or cache checks');
}
const cssIntegrity = `sha384-${createHash('sha384').update(Buffer.from(await response.arrayBuffer())).digest('base64')}`;
if (cssIntegrity !== manifest.stylesheet.integrity) throw new Error('Published CSS SRI mismatch');
console.log('Published CSS verified:', manifest.stylesheet.url);
