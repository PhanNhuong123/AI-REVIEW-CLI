import chalk from "chalk";
import { Command } from "commander";
import { MemoryManager } from "../memory/manager.js";

function renderBar(value: number, max: number, width = 10) {
  if (max <= 0) return "░".repeat(width);
  const filled = Math.round((value / max) * width);
  return "█".repeat(filled) + "░".repeat(Math.max(0, width - filled));
}

export const statsCommand = new Command("stats")
  .description("Show skill stats based on memory data")
  .action(async () => {
    const memoryManager = new MemoryManager();
    const db = await memoryManager.getStats();

    if (!db.memories.length) {
      console.log(chalk.gray("Chưa có dữ liệu memory để thống kê."));
      return;
    }

    const total = db.memories.length;
    const weaknesses = Object.entries(db.stats.weaknesses);
    const maxValue = weaknesses.reduce(
      (max, [, value]) => Math.max(max, value),
      0,
    );

    console.log("USER SKILL PROFILE");
    console.log("------------------");
    console.log(`Level: ${db.stats.level}`);
    console.log(`Exp: ${db.stats.exp}/${db.stats.level * 500}`);
    console.log("");
    console.log("WEAKNESS RADAR:");

    for (const [key, value] of weaknesses) {
      const bar = renderBar(value, maxValue);
      const label = key.padEnd(13, " ");
      console.log(`${label} ${bar} (${value}/${total})`);
    }
  });
