import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("PostgreSQL migration files exist and contain 87 tables + 62 RLS policies", () => {
  const s1 = fs.readFileSync("db/migrations/0001_initial_schema.sql", "utf8");
  const s2 = fs.readFileSync("db/migrations/0002_rls_policies.sql", "utf8");
  const tableMatches = s1.match(/CREATE TABLE IF NOT EXISTS/g) ?? [];
  const rlsMatches = s2.match(/ENABLE ROW LEVEL SECURITY/g) ?? [];
  assert.equal(tableMatches.length, 87);
  assert.equal(rlsMatches.length, 62);
});

test("migrate-to-neon.mjs exits with code 1 when DIRECT_URL is missing", async () => {
  const { spawnSync } = await import("node:child_process");
  const res = spawnSync(process.execPath, ["scripts/migrate-to-neon.mjs"], {
    env: { ...process.env, DIRECT_URL: "" },
    encoding: "utf8",
  });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /DIRECT_URL is not set/);
});
