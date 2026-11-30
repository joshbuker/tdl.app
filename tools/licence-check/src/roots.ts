import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The install roots that live outside the root workspace: each `apps/client/src-*` folder that has
 * its own `pnpm-workspace.yaml` (Quasar's Capacitor and Electron modes install there), as paths
 * relative to `repoRoot`, sorted.
 */
export function findNestedRoots(repoRoot: string): string[] {
  const clientDir = join(repoRoot, 'apps', 'client');
  if (!existsSync(clientDir)) return [];
  return readdirSync(clientDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('src-'))
    .filter((entry) => existsSync(join(clientDir, entry.name, 'pnpm-workspace.yaml')))
    .map((entry) => `apps/client/${entry.name}`)
    .sort();
}
