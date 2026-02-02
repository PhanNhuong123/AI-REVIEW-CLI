import {
    buildJiraTicketUrl,
    extractIssueKey,
    getJiraTicketText,
    isJiraTicketUrl,
} from "../ai/jira.js";
import { buildContext, formatContext } from "../context/engine.js";
import { getBranchName, getDiff } from "../git/diff.js";
import { MemoryManager, extractJsonBlock } from "../memory/manager.js";

import chalk from "chalk";
import { Command } from "commander";
import fs from "node:fs/promises";
import path from "node:path";
import { askAI } from "../ai/index.js";
import { JIRA_BASE_URL } from "../constants/jira.js";
import { renderMarkdown } from "../render/markdown.js";

async function readOptionalFile(filePath?: string) {
    if (!filePath) return "";
    try {
        return await fs.readFile(filePath, "utf8");
    } catch {
        return "";
    }
}

async function readTicket(
    ticket?: string,
    ticketFile?: string,
    branchName?: string,
) {
    if (ticket) {
        const text = ticket.trim();
        if (!text) return "";
        if (isJiraTicketUrl(text)) {
            try {
                return await getJiraTicketText(text);
            } catch (error) {
                const message =
                    error instanceof Error ? error.message : String(error);
                console.log(chalk.red(`Jira fetch failed: ${message}`));
                return text;
            }
        }
        return text;
    }
    if (ticketFile) {
        const content = await readOptionalFile(ticketFile);
        const text = content.trim();
        if (text) {
            if (isJiraTicketUrl(text)) {
                try {
                    return await getJiraTicketText(text);
                } catch (error) {
                    const message =
                        error instanceof Error ? error.message : String(error);
                    console.log(chalk.red(`Jira fetch failed: ${message}`));
                    return text;
                }
            }
            return text;
        }
    }

    const extractedKey = branchName ? extractIssueKey(branchName) : "";
    if (!extractedKey) return "";

    const baseUrl = process.env[JIRA_BASE_URL];
    if (!baseUrl) return `Jira: ${extractedKey}`;

    const ticketUrl = buildJiraTicketUrl(baseUrl, extractedKey);
    console.log(chalk.yellow(`Fetching Jira ticket ${ticketUrl}...`));

    try {
        return await getJiraTicketText(ticketUrl);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.log(chalk.red(`Jira fetch failed: ${message}`));
        return `Jira: ${extractedKey}`;
    }
}

async function directoryExists(dirPath: string) {
    try {
        const stat = await fs.stat(dirPath);
        return stat.isDirectory();
    } catch {
        return false;
    }
}

export const reviewCommand = new Command("review")
    .description("AI review code changes")
    .option("--deep", "Deep analysis")
    .option("--ticket <text>", "Ticket/Requirement description")
    .option("--ticket-file <path>", "Ticket/Requirement file path")
    .option("--rules <path>", "Personal rules file", "../../rules.md")
    .option("--memory <path>", "Checklist/lessons learned file")
    .option("--not-get-ticket", "Do not fetch ticket from Jira")
    .option(
        "--stack <text>",
        "Tech stack for reviewer",
        "TypeScript/NodeJS/.Net/CSharp",
    )
    .action(async (opts) => {
        console.log(chalk.yellow("Reading git diff..."));

        const diff = await getDiff();
        if (!diff.trim()) {
            console.log(chalk.gray("No changes found."));
            return;
        }

        const branchName = await getBranchName();
        const repoRoot = process.cwd();
        const defaultSourceRoot = path.join(repoRoot, "src");
        const sourceRoot = (await directoryExists(defaultSourceRoot))
            ? defaultSourceRoot
            : repoRoot;

        console.log(chalk.yellow("Building context engine..."));
        const context = await buildContext(diff, sourceRoot);
        const relatedCode = formatContext(context, repoRoot);

        const ticketInfo = opts.notGetTicket
            ? (opts.ticket || "").trim()
            : (
                  await readTicket(opts.ticket, opts.ticketFile, branchName)
              ).trim();

        const rules = (await readOptionalFile(opts.rules)).trim();
        const memory = (await readOptionalFile(opts.memory)).trim();
        const memoryManager = new MemoryManager();
        const memoryAlert = await memoryManager.getTopWeaknesses(3);

        const promptText = `
  Role: Bạn là Tech Lead chuyên về ${opts.stack}.
  Context:

  Goal (Ticket/Requirement):
  ${ticketInfo || "(Không có thông tin ticket)"}

  Branch: ${branchName}

  Changed Code (git diff):
  ${diff}

  Related Code (auto-collected):
  ${relatedCode}

  My Rules (Personal Coding Standard):
  ${rules || "(Không có rules)"}

  Past Lessons / Checklist (optional):
  ${memory || "(Không có checklist)"}

  Personal Weakness Signals (auto):
  ${memoryAlert || "(Không có dữ liệu lịch sử)"}

  Task: Thực hiện review theo 3 bước (Multi-Agent giả lập):
  1) The Architect (Logic/Flow): so sánh Code vs Ticket. Kiểm tra data flow có đứt gãy không, logic có đúng hướng không.
  2) The Convention Guardian (Naming/Style): kiểm tra clean code, naming, complexity, quy tắc cá nhân.
  3) The Skeptic (Edge Cases): tìm các tình huống biên, null/undefined, retry/double-submit, lỗi từ API.

  Output format (Markdown):
  - ## Summary
  - ## Architect
  - ## Convention Guardian
  - ## Skeptic
  - ## Suggested Refactors (nếu có)

  Sau khi review xong, hãy tóm tắt 1 bài học quan trọng nhất từ lỗi sai dưới dạng JSON block trong fenced code \`\`\`json \`\`\`, format:
  { "category": string, "severity": "High|Medium|Low", "tags": string[], "bad_code": string, "lesson": string }

  ${opts.deep ? "Yêu cầu review rất kỹ, ưu tiên phát hiện bug tiềm ẩn và rủi ro production." : ""}
  `;

        console.log(chalk.cyan("Asking AI..."));
        const result = await askAI(promptText);

        renderMarkdown(result);

        const extracted = extractJsonBlock(result);
        if (extracted) {
            const saved = await memoryManager.saveMemory(extracted);
            if (saved) {
                console.log(
                    chalk.green("🧠 Đã ghi nhớ bài học mới vào bộ nhớ."),
                );
            }
        }
    });
