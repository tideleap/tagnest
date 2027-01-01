/**
 * Real SQLite-backed D1 adapter for end-to-end backend evaluation.
 *
 * Unlike `dbMock.ts` (a pattern-matching SQL stub), this adapter executes the
 * actual migration files and the actual SQL emitted by Pages Functions. That
 * makes it suitable for evaluating cross-module invariants — auto-organize →
 * primary placement → sync-pull / category writeback — where a stub could
 * silently accept a statement shape that D1/SQLite would reject.
 *
 * Requires Node >= 22.5 (`node:sqlite`). Vitest backend tests run in plain Node.
 */
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Env } from '../../functions/_lib/env';

type Param = string | number | bigint | Uint8Array | null | undefined;

function normalizeParam(value: Param): string | number | bigint | Uint8Array | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value;
}

export class SqliteD1 {
  readonly raw: DatabaseSync;

  constructor(migrationsDir?: string) {
    this.raw = new DatabaseSync(':memory:');
    const dir = migrationsDir ?? fileURLToPath(new URL('../../migrations', import.meta.url));
    for (const file of readdirSync(dir).sort()) {
      if (!file.endsWith('.sql')) continue;
      this.raw.exec(readFileSync(`${dir}/${file}`, 'utf8'));
    }
  }

  prepare(sql: string) {
    const params: Array<string | number | bigint | Uint8Array | null> = [];
    const stmt = {
      bind: (...values: Param[]) => {
        params.length = 0;
        for (const v of values) params.push(normalizeParam(v));
        return stmt;
      },
      first: async <T = Record<string, unknown>>(): Promise<T | null> => {
        const row = this.raw.prepare(sql).get(...params) as T | undefined;
        return row ?? null;
      },
      all: async <T = Record<string, unknown>>(): Promise<{ results: T[] }> => ({
        results: this.raw.prepare(sql).all(...params) as T[],
      }),
      run: async (): Promise<{ success: boolean; meta: { changes: number } }> => {
        const info = this.raw.prepare(sql).run(...params);
        return { success: true, meta: { changes: Number(info.changes) } };
      },
    };
    return stmt;
  }

  async batch<T = Record<string, unknown>>(
    statements: Array<ReturnType<SqliteD1['prepare']>>,
  ): Promise<T[]> {
    this.raw.exec('BEGIN');
    try {
      const out: T[] = [];
      for (const stmt of statements) {
        const res = await stmt.all<T>();
        out.push(...res.results);
      }
      this.raw.exec('COMMIT');
      return out;
    } catch (err) {
      this.raw.exec('ROLLBACK');
      throw err;
    }
  }

  exec(sql: string, ...params: Param[]): void {
    if (params.length === 0) {
      this.raw.exec(sql);
      return;
    }
    this.raw.prepare(sql).run(...params.map(normalizeParam));
  }

  close(): void {
    this.raw.close();
  }
}

/** Builds a minimal Env carrying the real SQLite D1 instance. */
export function makeSqliteEnv(): { env: Env; db: SqliteD1 } {
  const db = new SqliteD1();
  const env = {
    DB: db,
    KV: {},
    BUCKET: {},
    AI: {},
  } as unknown as Env;
  return { env, db };
}
