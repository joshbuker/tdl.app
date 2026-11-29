// Installs each nested install root (see roots.ts) from its lockfile. Run from the repository root.
import { execFileSync } from 'node:child_process';
import { findNestedRoots } from './roots.ts';

for (const root of findNestedRoots('.')) {
  console.log(`Installing ${root}`);
  try {
    execFileSync('pnpm', ['install', '--frozen-lockfile', '-C', root], { stdio: 'inherit' });
  } catch (error) {
    console.error(`Installing ${root} failed`);
    process.exit((error as { status?: number }).status ?? 1);
  }
}
