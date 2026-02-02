import { askAI, generatePrPrompt } from "../ai/index.js";
import {
    buildJiraTicketUrl,
    extractIssueKey,
    getJiraTicketText,
    isJiraTicketUrl,
} from "../ai/jira.js";
import { buildContext, formatContext } from "../context/engine.js";
import { getBranchDiff, getBranchDiffStat } from "../git/diff.js";
import { MemoryManager, extractJsonBlock } from "../memory/manager.js";

import chalk from "chalk";
import { Command } from "commander";
import fs from "node:fs/promises";
import path from "node:path";
import { JIRA_BASE_URL } from "../constants/jira.js";
import { renderMarkdown } from "../render/markdown.js";

const MAX_DIFF_LENGTH = 50000;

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

export const compareCommand = new Command("compare")
    .description(
        "Review sự khác biệt giữa branch hiện tại và target branch (master/develop)",
    )
    .argument("<targetBranch>", "Target branch to compare against")
    .option("--head <branch>", "Source branch (default: current)")
    .option("--deep", "Deep analysis")
    .option("--ticket <text>", "Ticket/Requirement description")
    .option("--ticket-file <path>", "Ticket/Requirement file path")
    .option("--rules <path>", "Personal rules file", "../../rules.md")
    .option("--memory <path>", "Checklist/lessons learned file")
    .option("--not-get-ticket", "Do not fetch ticket from Jira")
    .option("--fetch", "Fetch latest refs before diff")
    .option(
        "--stack <text>",
        "Tech stack for reviewer",
        "TypeScript/NodeJS/.Net/CSharp",
    )
    .action(async (targetBranch, opts) => {
        try {
            console.log(chalk.yellow("Reading git diff (triple-dot)..."));

            const { diff: rawDiff, currentBranch } = await getBranchDiff(
                targetBranch,
                opts.head,
                opts.fetch,
            );

            if (!rawDiff.trim()) {
                console.log(chalk.gray("No changes found."));
                return;
            }

            let diff = rawDiff;
            let isStatMode = false;

            if (diff.length > MAX_DIFF_LENGTH) {
                console.warn(
                    chalk.yellow(
                        "⚠️ Diff quá lớn! Đang chuyển sang chế độ 'File Summary'...",
                    ),
                );
                const stat = await getBranchDiffStat(
                    targetBranch,
                    opts.head,
                    opts.fetch,
                );
                if (!stat.diff.trim()) {
                    console.log(chalk.gray("No changes found."));
                    return;
                }
                diff = stat.diff;
                isStatMode = true;
            }

            const repoRoot = process.cwd();
            const defaultSourceRoot = path.join(repoRoot, "src");
            const sourceRoot = (await directoryExists(defaultSourceRoot))
                ? defaultSourceRoot
                : repoRoot;

            let relatedCode = "";
            if (!isStatMode) {
                console.log(chalk.yellow("Building context engine..."));
                const context = await buildContext(diff, sourceRoot);
                relatedCode = formatContext(context, repoRoot);
            } else {
                relatedCode =
                    "(Diff quá lớn, chỉ gửi file summary nên không build context)";
            }

            const ticketInfo = opts.notGetTicket
                ? (opts.ticket || "").trim()
                : (
                      await readTicket(
                          opts.ticket,
                          opts.ticketFile,
                          currentBranch,
                      )
                  ).trim();

            const rules = (await readOptionalFile(opts.rules)).trim();
            const memory = (await readOptionalFile(opts.memory)).trim();
            const memoryManager = new MemoryManager();
            const memoryAlert = await memoryManager.getTopWeaknesses(3);

            const promptText = generatePrPrompt({
                diff,
                target: targetBranch,
                source: currentBranch,
                stack: opts.stack,
                ticketInfo,
                relatedCode,
                rules,
                memory,
                memoryAlert,
                deep: opts.deep,
                isStatMode,
            });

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
        } catch (error) {
            const message =
                error instanceof Error ? error.message : String(error);
            console.error(
                chalk.red(
                    `❌ Lỗi: Không thể so sánh với nhánh ${targetBranch}. ${message}`,
                ),
            );
        }
    });
