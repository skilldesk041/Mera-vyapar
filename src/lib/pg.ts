import fs from "node:fs";
import path from "node:path";
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg";

declare global {
  var __mvPgPool: Pool | undefined;
  var __mvPgSchemaReady: Promise<void> | undefined;
}

export class PgDatabaseError extends Error {
  readonly code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.name = "PgDatabaseError";
    this.code = code;
  }
}

export function isPostgresConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

/**
 * Ensures PostgreSQL schema (87 tables + 62 RLS policies) is initialized on first boot.
 * Safe & idempotent: runs at most once per server isolate, allowing zero-config deployment
 * on any PostgreSQL provider (Neon, Supabase, Railway, etc.) just by setting DATABASE_URL.
 */
export async function ensurePgSchemaReady(): Promise<void> {
  if (!isPostgresConfigured()) return;
  if (!globalThis.__mvPgSchemaReady) {
    globalThis.__mvPgSchemaReady = (async () => {
      const pool = getPgPool();
      const res = await pool.query<{ c: number }>(
        "SELECT COUNT(*)::int AS c FROM information_schema.tables WHERE table_schema = 'public'"
      );
      if (res.rows[0]?.c >= 87) return;

      const migDir = path.join(process.cwd(), "db", "migrations");
      const sql1 = fs.readFileSync(path.join(migDir, "0001_initial_schema.sql"), "utf8");
      const sql2 = fs.readFileSync(path.join(migDir, "0002_rls_policies.sql"), "utf8");
      await pool.query(sql1);
      await pool.query(sql2);
    })().catch((err) => {
      globalThis.__mvPgSchemaReady = undefined;
      throw err;
    });
  }
  return globalThis.__mvPgSchemaReady;
}

export function getPgPool(): Pool {
  if (!globalThis.__mvPgPool) {
    const connectionString = process.env.DATABASE_URL?.trim();
    if (!connectionString) {
      throw new PgDatabaseError("DATABASE_URL is not configured.");
    }
    globalThis.__mvPgPool = new Pool({
      connectionString,
      max: 5,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 5_000,
      ssl: connectionString.includes("sslmode=require")
        ? { rejectUnauthorized: true }
        : undefined,
    });
  }
  return globalThis.__mvPgPool;
}

export async function pgQuery<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = []
): Promise<QueryResult<T>> {
  const pool = getPgPool();
  try {
    return await pool.query<T>(text, params);
  } catch (err) {
    const code = (err as { code?: string })?.code;
    throw new PgDatabaseError(
      err instanceof Error ? err.message : "PostgreSQL query failed.",
      code
    );
  }
}

export interface TransactionOptions {
  businessId?: string;
}

/**
 * Executes `fn` inside a PostgreSQL ACID transaction.
 * If `businessId` is provided, sets transaction-scoped `app.current_business_id`
 * via `set_config(..., true)` (SET LOCAL) so RLS is enforced safely across pooled connections.
 */
export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>,
  options: TransactionOptions = {}
): Promise<T> {
  const pool = getPgPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (options.businessId) {
      await client.query(
        "SELECT set_config('app.current_business_id', $1, true)",
        [options.businessId]
      );
    }
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Ignore rollback errors after failed query
    }
    const code = (err as { code?: string })?.code;
    if (err instanceof PgDatabaseError) throw err;
    throw new PgDatabaseError(
      err instanceof Error ? err.message : "Transaction failed.",
      code
    );
  } finally {
    client.release();
  }
}
