import fs from "node:fs";
import path from "node:path";
import { DB_PATH, getDb } from "../src/lib/db";
import {
  migrateSqliteToFirestore,
  reconcileSqliteAndFirestore,
} from "../src/lib/firestore-sync";

function loadEnvFile(filePath: string) {
  if (!fs.existsSync(filePath)) return;
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(trimmed);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
    }
  }
}

async function main() {
  loadEnvFile(path.join(process.cwd(), ".env.local"));
  loadEnvFile(path.join(process.cwd(), ".env"));

  const args = new Set(process.argv.slice(2));
  const dryRun = args.has("--dry-run");
  const reconcileOnly = args.has("--reconcile");

  const db = getDb();

  if (reconcileOnly) {
    const rec = await reconcileSqliteAndFirestore(db);
    console.log("Reconciliation:", JSON.stringify(rec, null, 2));
    process.exit(rec.matched ? 0 : 1);
  }

  console.log(
    dryRun
      ? "Running SQLite -> Cloud Firestore DRY-RUN migration..."
      : "Running SQLite -> Cloud Firestore LIVE migration (with backup)..."
  );

  const report = await migrateSqliteToFirestore(db, {
    dryRun,
    backup: () => {
      const backupDir = path.join(path.dirname(DB_PATH), "backups");
      fs.mkdirSync(backupDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const target = path.join(backupDir, `mera-vyapar-${stamp}.db`);
      // Include committed WAL pages in the backup.
      db.prepare("VACUUM INTO ?").run(target);
      return target;
    },
  });

  console.log("Migration Report:");
  console.log("  Dry Run:", report.dryRun);
  console.log("  Backup Path:", report.backupPath ?? "none (dry-run)");
  console.log("  Total Source Rows:", report.totalSourceRows);
  console.log("  Total Destination Docs:", report.totalMigratedDocs);
  console.log("  Failures:", report.failures.length);
  if (report.failures.length > 0) {
    console.error("  Failure details:", report.failures);
  }

  if (!dryRun) {
    const rec = await reconcileSqliteAndFirestore(db);
    console.log("Post-Migration Reconciliation:", JSON.stringify(rec, null, 2));
    if (!rec.matched || report.failures.length > 0) {
      process.exit(1);
    }
  }
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
