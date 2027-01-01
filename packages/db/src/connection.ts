import { Pool } from 'pg';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { schema } from './schema';
import { ensureSchema } from './migrations';

export type Database = NodePgDatabase<typeof schema>;

interface CachedDb {
  db: Database | null;
  url: string | null;
  pool: Pool | null;
  pglite: PGlite | null;
  initialized: boolean;
}

const globalKey = '__socialguardPostgresCache__';
const globalStore = globalThis as unknown as Record<string, CachedDb | undefined>;

function getCache(): CachedDb {
  if (!globalStore[globalKey]) {
    globalStore[globalKey] = {
      db: null,
      url: null,
      pool: null,
      pglite: null,
      initialized: false,
    };
  }
  return globalStore[globalKey]!;
}

/**
 * Connects to PostgreSQL via:
 * - Standard `pg.Pool` when `DATABASE_URL` is `postgresql://...` or `postgres://...`
 * - Embedded real PostgreSQL (`@electric-sql/pglite`) when `DATABASE_URL` starts with `pglite://`
 *   (e.g., `pglite://memory` for Vitest tests or `pglite://./.pgdata` for zero-setup local dev).
 */
export async function connectToDatabase(urlOverride?: string): Promise<Database> {
  const url =
    urlOverride || process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5432/socialguard';
  const cache = getCache();

  if (cache.db && cache.url === url && cache.initialized) {
    return cache.db;
  }

  if (cache.db && cache.url !== url) {
    await disconnectFromDatabase();
  }

  if (url.startsWith('pglite://')) {
    const target = url.slice('pglite://'.length);
    const pglite = target === 'memory' || target === ':memory:' ? new PGlite() : new PGlite(target);
    await pglite.waitReady;
    // Both drivers expose the identical Drizzle PostgreSQL query builder API
    const db = drizzlePglite(pglite, { schema }) as unknown as Database;
    await ensureSchema(db);
    cache.db = db;
    cache.url = url;
    cache.pglite = pglite;
    cache.pool = null;
    cache.initialized = true;
    return db;
  }

  const pool = new Pool({
    connectionString: url,
    max: 15,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });

  const db = drizzlePg(pool, { schema });
  await ensureSchema(db);

  cache.db = db;
  cache.url = url;
  cache.pool = pool;
  cache.pglite = null;
  cache.initialized = true;
  return db;
}

export function getDb(): Database {
  const cache = getCache();
  if (!cache.db) {
    throw new Error('PostgreSQL database has not been initialized. Call connectToDatabase() first.');
  }
  return cache.db;
}

export async function checkDatabaseHealth(): Promise<boolean> {
  try {
    const db = await connectToDatabase();
    await db.execute(sql`SELECT 1`);
    return true;
  } catch {
    return false;
  }
}

export async function disconnectFromDatabase(): Promise<void> {
  const cache = getCache();
  if (cache.pool) {
    await cache.pool.end().catch(() => undefined);
  }
  if (cache.pglite) {
    await cache.pglite.close().catch(() => undefined);
  }
  cache.db = null;
  cache.url = null;
  cache.pool = null;
  cache.pglite = null;
  cache.initialized = false;
}
