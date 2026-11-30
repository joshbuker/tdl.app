// Keeps SQL from the window away from the file system: no ATTACH, DETACH, VACUUM or PRAGMA reaches
// SQLite on desktop. No Electron import, so Vitest tests it against the store's own statements.
import { constants, type DatabaseSync } from 'node:sqlite';

/**
 * The PRAGMAs the window may run. Empty: neither `@tdl/device-store` (its driver, migrations and
 * Drizzle queries) nor the window's platform code runs any PRAGMA. Add a name here only when the
 * store starts to use it, and never one that touches files (e.g. `journal_mode`, `wal_checkpoint`).
 */
const ALLOWED_PRAGMAS = new Set<string>();

const FORBIDDEN_KEYWORDS = new Set(['ATTACH', 'DETACH', 'VACUUM']);

interface Word {
  word: string;
  end: number;
}

/** The bare words of a statement, uppercased, with where each ends: string literals, quoted identifiers and comments skipped. */
function bareWords(sql: string): Word[] {
  const words: Word[] = [];
  let i = 0;
  const skipQuoted = (close: string, doubled: boolean): void => {
    i += 1;
    while (i < sql.length) {
      if (sql[i] === close && doubled && sql[i + 1] === close) i += 2;
      else if (sql[i] === close) {
        i += 1;
        return;
      } else i += 1;
    }
  };
  while (i < sql.length) {
    const c = sql[i] ?? '';
    if (c === "'" || c === '"' || c === '`') skipQuoted(c, true);
    else if (c === '[') skipQuoted(']', false);
    else if (c === '-' && sql[i + 1] === '-') {
      const end = sql.indexOf('\n', i);
      i = end === -1 ? sql.length : end + 1;
    } else if (c === '/' && sql[i + 1] === '*') {
      const end = sql.indexOf('*/', i + 2);
      i = end === -1 ? sql.length : end + 2;
    } else if (/[A-Za-z_]/.test(c)) {
      const start = i;
      while (i < sql.length && /[A-Za-z0-9_$]/.test(sql[i] ?? '')) i += 1;
      words.push({ word: sql.slice(start, i).toUpperCase(), end: i });
    } else i += 1;
  }
  return words;
}

/** The name in `PRAGMA [schema.]name`, lower-cased ('' if missing). */
function pragmaName(sql: string, words: Word[], index: number): string {
  const first = words[index + 1];
  if (!first) return '';
  const second = words[index + 2];
  const hasSchema = second !== undefined && /^\s*\./.test(sql.slice(first.end));
  return (hasSchema ? second : first).word.toLowerCase();
}

/**
 * Throws `forbidden-sql` for a statement that would ATTACH, DETACH or VACUUM, or runs a PRAGMA
 * (statement or `pragma_*` table-valued function) outside `ALLOWED_PRAGMAS`, wherever it appears
 * outside a string literal, quoted identifier or comment (so a second statement or `EXPLAIN` can't
 * hide one either).
 */
export function checkSql(sql: string): void {
  const words = bareWords(sql);
  for (const [index, { word }] of words.entries()) {
    const forbidden =
      FORBIDDEN_KEYWORDS.has(word) ||
      (word === 'PRAGMA' && !ALLOWED_PRAGMAS.has(pragmaName(sql, words, index))) ||
      (word.startsWith('PRAGMA_') &&
        !ALLOWED_PRAGMAS.has(word.slice('PRAGMA_'.length).toLowerCase()));
    if (forbidden) throw new Error('forbidden-sql');
  }
}

/** The authorizer action codes `sqlAuthorizer` reads from `node:sqlite`'s `constants`. */
export interface AuthorizerConstants {
  SQLITE_OK: number;
  SQLITE_DENY: number;
  SQLITE_ATTACH: number;
  SQLITE_DETACH: number;
  SQLITE_PRAGMA: number;
}

/**
 * A `DatabaseSync.setAuthorizer` callback that has SQLite itself refuse ATTACH (which `VACUUM INTO`
 * also asks for), DETACH and every PRAGMA, including `pragma_*` functions: a second layer behind
 * `checkSql`, which stays the tested one.
 */
export function sqlAuthorizer(constants: AuthorizerConstants): (actionCode: number) => number {
  return (actionCode) =>
    actionCode === constants.SQLITE_ATTACH ||
    actionCode === constants.SQLITE_DETACH ||
    actionCode === constants.SQLITE_PRAGMA
      ? constants.SQLITE_DENY
      : constants.SQLITE_OK;
}

/**
 * Hardens a new connection to the desktop's database: secure delete (deleted rows are overwritten,
 * so data wiped on logout or revocation doesn't linger in free pages), SQLite's defensive mode (no
 * writes to the schema table or other ways to corrupt the file) and `sqlAuthorizer`. Secure delete
 * comes first, since the authorizer then refuses every PRAGMA.
 */
export function guardConnection(
  db: Pick<DatabaseSync, 'exec' | 'enableDefensive' | 'setAuthorizer'>,
): void {
  db.exec('PRAGMA secure_delete = ON');
  db.enableDefensive(true);
  db.setAuthorizer(sqlAuthorizer(constants));
}
