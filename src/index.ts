#!/usr/bin/env node

import { Command } from "commander";
import dotenv from "dotenv";
import path from "path/win32";
import { fileURLToPath } from "url";
import { compareCommand } from "./commands/compare.js";
import { dojoCommand } from "./commands/dojo.js";
import { reviewCommand } from "./commands/reviews.js";
import { statsCommand } from "./commands/stats.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const program = new Command();

program
    .name("ai-review")
    .description("AI-powered code review CLI")
    .version("0.1.0");

program.addCommand(await reviewCommand);
program.addCommand(await compareCommand);
program.addCommand(await dojoCommand);
program.addCommand(await statsCommand);

program.parse();
