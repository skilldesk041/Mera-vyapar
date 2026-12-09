import fs from "node:fs";
import path from "node:path";

function walk(dir) {
  let res = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) res = res.concat(walk(p));
    else if (e.name === "route.ts") res.push(p);
  }
  return res;
}

const files = walk("src/app/api");
let instrumented = 0;
let skipped = 0;

for (const f of files) {
  let content = fs.readFileSync(f, "utf8");
  if (content.includes("withTelemetry")) {
    skipped++;
    continue;
  }
  const methods = [];
  content = content.replace(
    /export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/g,
    (_m, method) => {
      methods.push(method);
      return `async function _${method}`;
    }
  );
  if (methods.length === 0) {
    skipped++;
    continue;
  }
  const importLine = `import { withTelemetry } from "@/lib/telemetry/with-telemetry";\n`;
  content =
    importLine +
    content +
    "\n" +
    methods.map((m) => `export const ${m} = withTelemetry(_${m});`).join("\n") +
    "\n";
  fs.writeFileSync(f, content, "utf8");
  instrumented++;
}

console.log(`Total route files: ${files.length}, Instrumented: ${instrumented}, Skipped: ${skipped}`);
