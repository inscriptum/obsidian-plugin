#!/usr/bin/env node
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
const registry = await fetch(`https://registry.npmjs.org/@insum%2frender-kit/${encodeURIComponent(version)}`, { redirect: 'error' });
if (registry.status === 200) throw new Error(`Package version ${version} is already published; release a new version`);
if (registry.status !== 404) throw new Error(`Registry lookup failed: ${registry.status}`);
const result = spawnSync('npm', ['publish', tarball, '--access', 'public', '--ignore-scripts'], { stdio: 'inherit' });
if (result.status !== 0) throw new Error('npm publish failed');
