import chalk from "chalk";
import { Command } from "commander";
import { askAI } from "../ai/index.js";
import { MemoryManager } from "../memory/manager.js";
import { renderMarkdown } from "../render/markdown.js";

export const dojoCommand = new Command("dojo")
  .description("Generate a practice kata based on past mistakes")
  .option("--answer <text>", "Your solution to be graded")
  .action(async (opts) => {
    const memoryManager = new MemoryManager();
    const memory = await memoryManager.pickRandomMemory();

    if (!memory) {
      console.log(chalk.gray("Chưa có dữ liệu memory để luyện tập."));
      return;
    }

    const basePrompt = `
Bạn là huấn luyện viên code. Hãy tạo một bài tập nhỏ (mini-kata) dựa trên bài học sau:
- Category: ${memory.category}
- Severity: ${memory.severity}
- Lesson: ${memory.lesson}
- Bad code (nếu có): ${memory.bad_code || "(không có)"}

Yêu cầu:
- Nêu đề bài rõ ràng.
- Đưa ra input/output mong đợi (nếu phù hợp).
- Không đưa lời giải.
- Output bằng Markdown.
`;

    if (opts.answer) {
      const gradingPrompt = `
        ${basePrompt}

        Người học đã nộp lời giải sau:
        ${opts.answer}

        Hãy chấm điểm theo thang 10, chỉ ra lỗi (nếu có) và gợi ý cải thiện.
        Output bằng Markdown.
        `;

      console.log(chalk.cyan("🥋 Chấm bài..."));
      const result = await askAI(gradingPrompt);
      renderMarkdown(result);
      return;
    }

    console.log(chalk.cyan("🥋 Tạo bài tập..."));
    const result = await askAI(basePrompt);
    renderMarkdown(result);
  });
