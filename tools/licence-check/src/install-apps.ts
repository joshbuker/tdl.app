// Installs each nested install root (see roots.ts) from its lockfile. Run from the repository root.
import { execFileSync } from 'node:child_process';
import { findNestedRoots } from './roots.ts';

for (const root of findNestedRoots('.')) {
  console.log(`Installing ${root}`);
  execFileSync('pnpm', ['install', '--frozen-lockfile', '-C', root], { stdio: 'inherit' });
}
