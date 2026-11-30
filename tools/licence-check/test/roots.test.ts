import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { findNestedRoots } from '../src/roots.ts';

describe('findNestedRoots', () => {
  let repo: string;
  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'roots-'));
  });
  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  function folder(name: string, files: string[]) {
    mkdirSync(join(repo, 'apps/client', name), { recursive: true });
    for (const file of files) writeFileSync(join(repo, 'apps/client', name, file), '');
  }

  test('finds src-* folders that have their own pnpm-workspace.yaml', () => {
    folder('src-electron', ['pnpm-workspace.yaml']);
    folder('src-capacitor', ['pnpm-workspace.yaml']);
    folder('src-pwa', ['package.json']);
    folder('src', ['pnpm-workspace.yaml']);
    expect(findNestedRoots(repo)).toEqual(['apps/client/src-capacitor', 'apps/client/src-electron']);
  });

  test('finds nothing when there is no client app', () => {
    expect(findNestedRoots(repo)).toEqual([]);
  });
});
