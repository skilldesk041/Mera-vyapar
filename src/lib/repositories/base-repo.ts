import type { PoolClient, QueryResultRow } from "pg";
import { withTransaction } from "../pg";

/**
 * Runs a tenant-scoped operation inside a PostgreSQL ACID transaction
 * with `SET LOCAL app.current_business_id` enforced for RLS.
 */
export async function withTenantTx<T>(
  businessId: string,
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  if (!businessId || !businessId.trim()) {
    throw new Error("Unauthorized: businessId is required.");
  }
  return withTransaction(fn, { businessId });
}

export async function queryTenant<T extends QueryResultRow = QueryResultRow>(
  businessId: string,
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  return withTenantTx(businessId, async (client) => {
    const res = await client.query<T>(sql, params);
    return res.rows;
  });
}
