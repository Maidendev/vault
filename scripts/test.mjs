// Runs every *.test.ts in the repo as a plain tsx script (node:assert, no test framework).
// A file passes when it exits 0. Usage: npm test [filter]
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKIP = new Set([
  "node_modules",
  "dist",
  "out",
  "release",
  "reference",
  "design",
  "docs",
  ".git",
]);
const filter = process.argv[2] ?? "";

/** @param {string} dir @returns {string[]} */
function findTests(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...findTests(full));
    else if (entry.isFile() && entry.name.endsWith(".test.ts")) found.push(full);
  }
  return found;
}

const files = findTests(root)
  .filter((f) => f.includes(filter))
  .sort();
if (files.length === 0) {
  console.error("No *.test.ts files found.");
  process.exit(1);
}

let failed = 0;
for (const file of files) {
  const rel = path.relative(root, file).replaceAll("\\", "/");
  const run = spawnSync(process.execPath, ["--import", "tsx", file], {
    cwd: root,
    stdio: "inherit",
  });
  if (run.status === 0) {
    console.log(`PASS  ${rel}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${rel}`);
  }
}

console.log(`\n${files.length - failed} of ${files.length} test files passed.`);
process.exit(failed === 0 ? 0 : 1);
