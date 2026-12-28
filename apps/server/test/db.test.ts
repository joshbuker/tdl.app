import { sql } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { testDb } from './db.ts';

test("test databases don't wait for the disk on commit", async () => {
  const database = await testDb();
  try {
    const { rows } = await database.db.execute<{ fsync: string }>(sql`show fsync`);
    expect(rows).toEqual([{ fsync: 'off' }]);
  } finally {
    await database.close();
  }
});
