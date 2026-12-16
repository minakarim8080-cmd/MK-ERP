#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const isCheck = process.argv.includes("--check");

function collectFiles(dir, predicate, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectFiles(full, predicate, acc);
    else if (predicate(entry.name)) acc.push(full);
  }
  return acc;
}

const migrationsDir = path.join(rootDir, "supabase", "migrations");
const testsDir = path.join(rootDir, "supabase", "tests");
const appDir = path.join(rootDir, "src", "app");

const migrationFiles = collectFiles(migrationsDir, (n) => n.endsWith(".sql"));
const testFiles = collectFiles(testsDir, (n) => n.endsWith(".sql"));
const pageFiles = collectFiles(appDir, (n) => n === "page.tsx");
const routeFiles = collectFiles(appDir, (n) => n === "route.ts");

const tables = new Set();
const rpcs = new Set();

for (const file of migrationFiles) {
  const sql = fs.readFileSync(file, "utf8");
  for (const m of sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?public\.([a-zA-Z0-9_]+)/gi)) {
    tables.add(m[1].toLowerCase());
  }
  for (const m of sql.matchAll(/create\s+(?:or\s+replace\s+)?function\s+public\.([a-zA-Z0-9_]+)\s*\(/gi)) {
    rpcs.add(m[1].toLowerCase());
  }
}

const block = [
  "<!-- METRICS:START -->",
  "| Metric | Count | Source |",
  "| --- | ---: | --- |",
  `| SQL Migrations | ${migrationFiles.length} | \`supabase/migrations/*.sql\` |`,
  `| Public Base Tables | ${tables.size} | \`CREATE TABLE public.*\` |`,
  `| PostgreSQL RPC Functions | ${rpcs.size} | \`CREATE FUNCTION public.*\` |`,
  `| SQL Verification Suites | ${testFiles.length} | \`supabase/tests/*.sql\` |`,
  `| Next.js App Routes (Pages) | ${pageFiles.length} | \`src/app/**/page.tsx\` |`,
  `| Next.js API Route Handlers | ${routeFiles.length} | \`src/app/**/route.ts\` |`,
  "<!-- METRICS:END -->",
].join("\n");

const readmePath = path.join(rootDir, "README.md");
const readme = fs.readFileSync(readmePath, "utf8");
const startMarker = "<!-- METRICS:START -->";
const endMarker = "<!-- METRICS:END -->";
const startIdx = readme.indexOf(startMarker);
const endIdx = readme.indexOf(endMarker);

if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
  console.error("README.md is missing <!-- METRICS:START --> ... <!-- METRICS:END --> markers.");
  process.exit(1);
}

const currentSection = readme.slice(startIdx, endIdx + endMarker.length);
if (isCheck) {
  if (currentSection.trim() !== block.trim()) {
    console.error("README.md metrics are stale. Run `npm run metrics:readme` to update them.");
    process.exit(1);
  }
  console.log("README metrics check passed.");
  process.exit(0);
}

const updated =
  readme.slice(0, startIdx) + block + readme.slice(endIdx + endMarker.length);
fs.writeFileSync(readmePath, updated, "utf8");
console.log("Updated README.md metrics successfully.");
