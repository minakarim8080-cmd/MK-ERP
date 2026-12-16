#!/usr/bin/env node
import { spawn } from "node:child_process";

const existingNodeOpts = process.env.NODE_OPTIONS ? `${process.env.NODE_OPTIONS} ` : "";
const nextNodeOpts = existingNodeOpts.includes("--max-old-space-size=")
  ? existingNodeOpts.trim()
  : `${existingNodeOpts}--max-old-space-size=4096`.trim();

const cmd = process.platform === "win32" ? "npx.cmd" : "npx";
const child = spawn(cmd, ["next", "build"], {
  stdio: "inherit",
  env: {
    ...process.env,
    NODE_OPTIONS: nextNodeOpts,
  },
  shell: process.platform === "win32",
});

child.on("exit", (code) => {
  process.exit(code ?? 1);
});
