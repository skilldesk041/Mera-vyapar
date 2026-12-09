import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Pool } from "pg";

const DIRECT_URL = process.env.DIRECT_URL?.trim();
if (!DIRECT_URL) {
  console.error("ERROR: DIRECT_URL is not set. Provision Neon PostgreSQL and set DIRECT_URL in .env.local.");
  process.exit(1);
}

const sqlitePath = path.resolve(process.env.SQLITE_BACKUP_PATH || ".data/mera-vyapar.db");
if (!fs.existsSync(sqlitePath)) {
  console.error(`ERROR: SQLite source not found at ${sqlitePath}`);
  process.exit(1);
}

const PRIORITY_ORDER = [
  "users", "businesses", "business_members", "sessions",
  "warehouses", "company_branches", "company_shop_credentials",
  "inventory_units", "stock_groups", "stock_categories", "unit_conversions",
  "business_template_applications", "products", "warehouse_stock",
  "customers", "suppliers", "supplier_products",
  "account_groups", "account_ledgers", "cash_bank_accounts", "cost_centres", "income_expense_categories",
  "sales_invoices", "sales_items", "invoice_payments", "sales_returns", "customer_ledger", "customer_payments",
  "purchase_invoices", "purchase_items", "purchase_payments", "purchase_returns", "purchase_orders", "purchase_order_items", "supplier_ledger", "supplier_payments",
  "expenses", "accounting_vouchers", "accounting_entries", "bank_reconciliations",
  "sales_quotations", "sales_quotation_items", "payment_follow_ups"
];

function isBooleanCol(colName) {
  const n = colName.toLowerCase();
  return n.startsWith("is_") || n === "enabled" || n === "is_active" || n === "is_read" || n === "is_default";
}

const sqlite = new DatabaseSync(sqlitePath, { readOnly: true });
const pool = new Pool({ connectionString: DIRECT_URL, max: 2, keepAlive: true });

async function run() {
  try {
    const existingTables = await pool.query(
      "SELECT COUNT(*)::int AS c FROM information_schema.tables WHERE table_schema = 'public'"
    );
    if (existingTables.rows[0].c < 87) {
      console.log("1. Applying 0001_initial_schema.sql...");
      await pool.query(fs.readFileSync("db/migrations/0001_initial_schema.sql", "utf8"));

      console.log("2. Applying 0002_rls_policies.sql...");
      await pool.query(fs.readFileSync("db/migrations/0002_rls_policies.sql", "utf8"));
    } else {
      console.log("1-2. Schema & RLS already applied (87 tables present).");
    }

    const allTables = sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all()
      .map((r) => r.name);

    const orderedTables = [];
    const visited = new Set();
    function visit(t) {
      if (visited.has(t)) return;
      visited.add(t);
      const fks = sqlite.prepare(`PRAGMA foreign_key_list("${t}")`).all();
      for (const fk of fks) {
        if (fk.table && fk.table !== t && allTables.includes(fk.table)) {
          visit(fk.table);
        }
      }
      orderedTables.push(t);
    }
    for (const t of [...PRIORITY_ORDER.filter((x) => allTables.includes(x)), ...allTables]) {
      visit(t);
    }

    console.log(`3. Migrating ${orderedTables.length} tables in dependency order...`);
    for (const table of orderedTables) {
      const rows = sqlite.prepare(`SELECT * FROM "${table}"`).all();
      if (rows.length === 0) continue;

      const cols = Object.keys(rows[0]);
      const colList = cols.map((c) => `"${c}"`).join(", ");
      const CHUNK = 100;
      for (let offset = 0; offset < rows.length; offset += CHUNK) {
        const chunk = rows.slice(offset, offset + CHUNK);
        const vals = [];
        const tuples = chunk.map((row, rIdx) => {
          const base = rIdx * cols.length;
          const ph = cols.map((c, cIdx) => {
            const v = row[c];
            vals.push(v === undefined || v === null ? null : isBooleanCol(c) ? Boolean(Number(v)) : v);
            return `$${base + cIdx + 1}`;
          });
          return `(${ph.join(", ")})`;
        });
        const sql = `INSERT INTO "${table}" (${colList}) VALUES ${tuples.join(", ")} ON CONFLICT DO NOTHING`;
        await pool.query(sql, vals);
      }
      console.log(`   - ${table}: ${rows.length} rows processed`);
    }

    console.log("4. Reconciling row counts & financial totals...");
    let mismatches = 0;
    for (const table of orderedTables) {
      const srcCount = sqlite.prepare(`SELECT COUNT(*) as c FROM "${table}"`).get().c;
      const dstRes = await pool.query(`SELECT COUNT(*)::int AS c FROM "${table}"`);
      const dstCount = dstRes.rows[0].c;
      if (srcCount !== dstCount) {
        console.error(`   MISMATCH ${table}: sqlite=${srcCount} vs pg=${dstCount}`);
        mismatches++;
      }
    }

    const pgAcc = await pool.query(
      "SELECT COALESCE(SUM(debit), 0)::numeric(14,2) AS d, COALESCE(SUM(credit), 0)::numeric(14,2) AS c FROM accounting_entries"
    );
    if (pgAcc.rows[0].d !== pgAcc.rows[0].c) {
      console.error("   MISMATCH accounting_entries unbalanced:", pgAcc.rows[0]);
      mismatches++;
    }

    if (mismatches > 0) {
      throw new Error(`Reconciliation failed with ${mismatches} mismatch(es).`);
    }
    console.log("   Reconciliation PASSED (0 mismatches).");
  } finally {
    await pool.end();
  }
}

run().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
