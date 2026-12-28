import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    postgresUrl: string;
  }
}

/**
 * Starts one Postgres container for the whole run; each test file creates its own database in it.
 * `fsync=off`: commits don't wait for the disk, which was a quarter of the time of a test that
 * pushes thousands of operations. It only matters after a crash, and these databases are thrown away.
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const container = await new PostgreSqlContainer('postgres:18').withCommand(['postgres', '-c', 'fsync=off']).start();
  project.provide('postgresUrl', container.getConnectionUri());
  return async () => {
    await container.stop();
  };
}
