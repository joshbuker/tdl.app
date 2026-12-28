// Keeps each statement well under Postgres's limit of 65,535 bound parameters.
export const CHUNK = 1000;

/** The items in runs of at most `CHUNK`, for a statement each: together in one statement (joined with `or`, say) they'd pass the limit all the same. */
export function chunks<T>(items: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let start = 0; start < items.length; start += CHUNK) out.push(items.slice(start, start + CHUNK));
  return out;
}

/** The rows `query` gives for each chunk of `items`, together. An item given twice counts once. */
export async function inChunks<T, R>(items: Iterable<T>, query: (chunk: T[]) => PromiseLike<R[]>): Promise<R[]> {
  const rows: R[] = [];
  for (const chunk of chunks([...new Set(items)])) for (const row of await query(chunk)) rows.push(row);
  return rows;
}
