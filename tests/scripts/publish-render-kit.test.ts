import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const fixtures: string[] = [];
afterEach(() => {
  for (const fixture of fixtures.splice(0)) rmSync(fixture, { recursive: true, force: true });
});

function runRelease(status: number) {
  const fixture = realpathSync(mkdtempSync(join(tmpdir(), 'render-kit-publish-test-')));
  fixtures.push(fixture);
  const calls = join(fixture, 'calls.json');
  writeFileSync(join(fixture, 'package.json'), JSON.stringify({ version: '1.2.3' }));
  writeFileSync(join(fixture, 'mock.mjs'), `
    import childProcess from 'node:child_process';
    import { syncBuiltinESMExports } from 'node:module';
    import { writeFileSync } from 'node:fs';
    childProcess.spawnSync = (_command, args) => {
      if (args[0] === '--version') return { status: 0, stdout: '11.17.0' };
      writeFileSync(${JSON.stringify(calls)}, JSON.stringify(args));
      return { status: 0 };
    };
    syncBuiltinESMExports();
    globalThis.fetch = async (url) => {
      if (!url.startsWith('https://registry.npmjs.org/')) throw new Error('Unexpected network request: ' + url);
      return { status: ${status} };
    };
  `);
  const result = spawnSync(process.execPath, ['--import', join(fixture, 'mock.mjs'), resolve('scripts/publish-render-kit.mjs')], {
    cwd: fixture,
    env: { ...process.env, GITHUB_REF_NAME: '1.2.3' },
    encoding: 'utf8',
  });
  return { fixture, calls, result };
}

describe('render kit publication', () => {
  it('publishes the local archive once without checking the CDN', () => {
    const { fixture, calls, result } = runRelease(404);
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(readFileSync(calls, 'utf8'))).toEqual([
      'publish', join(fixture, 'dist', 'insum-render-kit-1.2.3.tgz'), '--access', 'public', '--ignore-scripts',
    ]);
  });

  it('refuses an already published version', () => {
    const { calls, result } = runRelease(200);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('already published');
    expect(() => readFileSync(calls)).toThrow();
  });

  it('does not publish when the registry lookup fails', () => {
    const { calls, result } = runRelease(503);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Registry lookup failed: 503');
    expect(() => readFileSync(calls)).toThrow();
  });
});
