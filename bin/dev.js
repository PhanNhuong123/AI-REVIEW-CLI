#!/usr/bin/env node

import { dirname, join } from "node:path";

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const tsxBin = join(__dirname, "../node_modules/.bin/tsx");

spawn(tsxBin, [join(__dirname, "../src/index.ts"), ...process.argv.slice(2)], {
  stdio: "inherit",
  shell: true,
});
