import { fileURLToPath } from 'node:url';
import { startE2eServer } from '@tdl/server/testing';
import { ELECTRON_E2E_PORT } from './fixtures.ts';

/**
 * Starts the server with Postgres on ELECTRON_E2E_PORT, the address `pnpm test:electron` builds
 * the desktop app for. It also serves dist/spa, which these tests don't use.
 */
export default async function globalSetup(): Promise<() => Promise<void>> {
  const server = await startE2eServer({
    webRoot: fileURLToPath(new URL('../dist/spa', import.meta.url)),
    port: ELECTRON_E2E_PORT,
  });
  return () => server.close();
}
