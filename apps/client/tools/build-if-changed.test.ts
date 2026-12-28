import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { buildIfChanged, inputsHash } from './build-if-changed.ts';

let root: string;

function write(path: string, content: string): void {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'build-if-changed-'));
  write('pnpm-lock.yaml', 'lock');
  write('tsconfig.base.json', '{}');
  write('apps/client/index.html', '<html>');
  write('apps/client/quasar.config.ts', 'config');
  write('apps/client/package.json', '{}');
  write('apps/client/src/App.vue', 'app');
  write('apps/client/public/favicon.ico', 'icon');
  write('packages/domain/package.json', '{}');
  write('packages/domain/src/index.ts', 'domain');
});

afterEach(() => {
  rmSync(root, { recursive: true });
});

describe('inputsHash', () => {
  test('is the same for the same tree, even when a file is written again', () => {
    const before = inputsHash(root, {});
    write('apps/client/src/App.vue', 'app');
    expect(inputsHash(root, {})).toBe(before);
  });

  test.each([
    'apps/client/src/App.vue',
    'apps/client/public/favicon.ico',
    'packages/domain/src/index.ts',
    'packages/domain/package.json',
    'pnpm-lock.yaml',
    'tsconfig.base.json',
    'apps/client/quasar.config.ts',
    'apps/client/index.html',
    'apps/client/package.json',
  ])('changes with the content of %s', (path) => {
    const before = inputsHash(root, {});
    write(path, 'changed');
    expect(inputsHash(root, {})).not.toBe(before);
  });

  test.each([
    'apps/client/src/pages/New.vue',
    'packages/sync/src/new.ts',
    'apps/client/postcss.config.js',
    'apps/client/env.d.ts',
    'apps/client/eslint.config.js',
    'apps/client/.env.local',
  ])('changes when %s is added', (path) => {
    const before = inputsHash(root, {});
    write(path, 'new');
    expect(inputsHash(root, {})).not.toBe(before);
  });

  test('changes when a source file is renamed or removed', () => {
    const before = inputsHash(root, {});
    rmSync(join(root, 'apps/client/src/App.vue'));
    const removed = inputsHash(root, {});
    write('apps/client/src/Main.vue', 'app');
    expect(new Set([before, removed, inputsHash(root, {})]).size).toBe(3);
  });

  test.each([
    'apps/client/e2e/shell.test.ts',
    'apps/client/dist/spa/index.html',
    'apps/client/src/display/dates.test.ts',
    'packages/domain/src/dates.test.ts',
    'packages/domain/test/dates.ts',
    'packages/domain/dist/index.js',
    'apps/client/README.md',
    'docs/open-items.md',
    'apps/server/src/app.ts',
  ])('ignores %s', (path) => {
    const before = inputsHash(root, {});
    write(path, 'changed');
    expect(inputsHash(root, {})).toBe(before);
  });

  test("changes with Node's version", () => {
    const before = inputsHash(root, {});
    expect(inputsHash(root, {}, process.version)).toBe(before);
    expect(inputsHash(root, {}, 'v0.0.1')).not.toBe(before);
  });

  test('changes with the variables the build reads, and no others', () => {
    const before = inputsHash(root, {});
    expect(inputsHash(root, { TDL_SERVER_URL: 'http://a' })).not.toBe(before);
    expect(inputsHash(root, { TDL_OTHER: '1' })).not.toBe(before);
    expect(inputsHash(root, { QCLI_FLAG: '1' })).not.toBe(before);
    expect(inputsHash(root, { HOME: '/somewhere', TDL_SERVER_URL: undefined })).toBe(before);
  });
});

describe('buildIfChanged', () => {
  const page = 'apps/client/dist/spa/index.html';
  const build = vi.fn(() => {
    write(page, 'built');
    return true;
  });
  const run = (env = {}) => buildIfChanged(root, env, build);

  beforeEach(() => {
    build.mockClear();
  });

  test('builds when nothing is stored, then not again', () => {
    expect(run()).toBe(true);
    expect(run()).toBe(true);
    expect(build).toHaveBeenCalledTimes(1);
  });

  test('builds again when an input changed', () => {
    run();
    write('apps/client/src/App.vue', 'changed');
    run();
    expect(build).toHaveBeenCalledTimes(2);
  });

  test('builds again when dist/spa/index.html is missing', () => {
    run();
    rmSync(join(root, page));
    run();
    expect(build).toHaveBeenCalledTimes(2);
  });

  test('builds again when another build has replaced the output', () => {
    run();
    write(page, 'built for another server');
    run();
    expect(build).toHaveBeenCalledTimes(2);
  });

  test.each(['', '{"inputs":"', 'null', '[]'])(
    'builds again when what it stored reads %j',
    (text) => {
      run();
      write('apps/client/dist/spa.build.json', text);
      expect(run()).toBe(true);
      run();
      expect(build).toHaveBeenCalledTimes(2);
    },
  );

  test('stores nothing for a failed build, even one that left an output', () => {
    run();
    write('apps/client/src/App.vue', 'broken');
    build.mockReturnValueOnce(false);
    expect(run()).toBe(false);
    write('apps/client/src/App.vue', 'app');
    run();
    expect(build).toHaveBeenCalledTimes(3);
  });

  test('stores nothing when an input changed during the build', () => {
    build.mockImplementationOnce(() => {
      write(page, 'built');
      write('apps/client/src/App.vue', 'edited meanwhile');
      return true;
    });
    run();
    write('apps/client/src/App.vue', 'app');
    run();
    expect(build).toHaveBeenCalledTimes(2);
  });

  test('keeps what it stores out of the built app', () => {
    run();
    expect(existsSync(join(root, 'apps/client/dist/spa.build.json'))).toBe(true);
    expect(readdirSync(join(root, 'apps/client/dist/spa'))).toEqual(['index.html']);
  });
});
