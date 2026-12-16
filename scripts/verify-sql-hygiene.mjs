#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const migrationsDir = path.join(rootDir, "supabase", "migrations");
const testsDir = path.join(rootDir, "supabase", "tests");

const migrationFiles = fs
  .readdirSync(migrationsDir)
  .filter((f) => f.endsWith(".sql"))
  .sort();

const definedFunctions = new Map(); // name -> Set of param counts
const definedTables = new Set();
const definedViews = new Set();
const explicitRlsTables = new Set();
const explicitForceRlsTables = new Set();
let hasDynamicForceRlsSweep = false;

function splitTopLevelCommas(str) {
  const parts = [];
  let parenDepth = 0;
  let bracketDepth = 0;
  let inSingleQuote = false;
  let current = "";
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (inSingleQuote) {
      current += ch;
      if (ch === "'" && str[i + 1] === "'") {
        current += str[i + 1];
        i += 1;
      } else if (ch === "'") {
        inSingleQuote = false;
      }
      continue;
    }
    if (ch === "'") {
      inSingleQuote = true;
      current += ch;
      continue;
    }
    if (ch === "(") parenDepth += 1;
    else if (ch === ")") parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === "[") bracketDepth += 1;
    else if (ch === "]") bracketDepth = Math.max(0, bracketDepth - 1);

    if (ch === "," && parenDepth === 0 && bracketDepth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

for (const file of migrationFiles) {
  const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");

  for (const m of sql.matchAll(/create\s+(?:or\s+replace\s+)?function\s+public\.([a-zA-Z0-9_]+)\s*\(([\s\S]*?)\)\s*returns/gi)) {
    const fnName = m[1].toLowerCase();
    const paramsRaw = m[2].trim();
    const count = paramsRaw === "" ? 0 : splitTopLevelCommas(paramsRaw).length;
    if (!definedFunctions.has(fnName)) definedFunctions.set(fnName, new Set());
    definedFunctions.get(fnName).add(count);
  }

  for (const m of sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?public\.([a-zA-Z0-9_]+)/gi)) {
    definedTables.add(m[1].toLowerCase());
  }

  for (const m of sql.matchAll(/create\s+(?:or\s+replace\s+)?view\s+public\.([a-zA-Z0-9_]+)/gi)) {
    definedViews.add(m[1].toLowerCase());
  }

  for (const m of sql.matchAll(/alter\s+table\s+(?:if\s+exists\s+)?public\.([a-zA-Z0-9_]+)\s+enable\s+row\s+level\s+security/gi)) {
    explicitRlsTables.add(m[1].toLowerCase());
  }

  for (const m of sql.matchAll(/alter\s+table\s+(?:if\s+exists\s+)?public\.([a-zA-Z0-9_]+)\s+force\s+row\s+level\s+security/gi)) {
    explicitForceRlsTables.add(m[1].toLowerCase());
  }

  if (
    sql.includes("relforcerowsecurity") ||
    (sql.includes("alter table public.%I enable row level security") &&
      sql.includes("alter table public.%I force row level security"))
  ) {
    hasDynamicForceRlsSweep = true;
  }
}

const errors = [];

// 1. Validate GRANT / REVOKE ON FUNCTION signatures against definitions
for (const file of migrationFiles) {
  const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
  for (const m of sql.matchAll(/(?:grant|revoke)[^;]*?on\s+function\s+public\.([a-zA-Z0-9_]+)\s*\(([^;]*?)\)\s+(?:to|from)/gi)) {
    const fnName = m[1].toLowerCase();
    const argsRaw = m[2].trim();
    const isRegprocGuarded = new RegExp(
      `to_regprocedure\\s*\\(\\s*'public\\.${fnName}\\s*\\(`,
      "i"
    ).test(sql);
    if (isRegprocGuarded) continue;
    const argCount = argsRaw === "" ? 0 : splitTopLevelCommas(argsRaw).length;
    const arities = definedFunctions.get(fnName);
    if (!arities || !arities.has(argCount)) {
      errors.push(
        `[GRANT MISMATCH] ${file}: public.${fnName}(${argsRaw}) [arity=${argCount}] does not match defined function arities (${arities ? [...arities].join(",") : "none"}).`
      );
    }
  }
}

// 2. Validate RLS + FORCE RLS coverage
if (!hasDynamicForceRlsSweep) {
  for (const tbl of definedTables) {
    if (!explicitRlsTables.has(tbl) || !explicitForceRlsTables.has(tbl)) {
      errors.push(`[RLS MISSING] public.${tbl} lacks ENABLE/FORCE ROW LEVEL SECURITY.`);
    }
  }
}

// 3. Validate SQL test files do not insert into legacy tenant_members view/missing tables
if (fs.existsSync(testsDir)) {
  const testFiles = fs
    .readdirSync(testsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  for (const file of testFiles) {
    const sql = fs.readFileSync(path.join(testsDir, file), "utf8");
    if (/insert\s+into\s+public\.tenant_members\b/i.test(sql)) {
      errors.push(
        `[TEST SCHEMA DRIFT] supabase/tests/${file}: still inserts into deprecated public.tenant_members instead of public.memberships.`
      );
    }
    for (const m of sql.matchAll(/insert\s+into\s+public\.([a-zA-Z0-9_]+)/gi)) {
      const tbl = m[1].toLowerCase();
      if (!definedTables.has(tbl)) {
        errors.push(
          `[UNDEFINED TABLE] supabase/tests/${file}: inserts into public.${tbl}, which is not defined in supabase/migrations/*.sql.`
        );
      }
    }
  }
}

if (errors.length > 0) {
  console.error("SQL Hygiene Verification FAILED:");
  for (const err of errors) console.error(" -", err);
  process.exit(1);
}

console.log(
  `SQL Hygiene OK: ${migrationFiles.length} migrations, ${definedTables.size} tables, ${definedFunctions.size} RPCs, FORCE RLS sweep=${hasDynamicForceRlsSweep}.`
);
