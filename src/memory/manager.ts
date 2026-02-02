import type { Memory, MemoryDb, MemoryStats } from "./types.js";

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const DB_VERSION = 1;
const DEFAULT_DB: MemoryDb = {
  version: DB_VERSION,
  stats: {
    level: 1,
    exp: 0,
    weaknesses: {},
  },
  memories: [],
};

function getDbPath() {
  return path.join(os.homedir(), ".ai-review-cli", "memory.json");
}

function coerceArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item));
  if (!value) return [];
  return [String(value)];
}

function normalizeMemory(
  input: Record<string, unknown>,
): Omit<Memory, "id" | "date"> {
  const category = String(input.category || "Other");
  const severity = String(input.severity || "Medium");
  const lesson = String(input.lesson || input.lesson_learned || "");

  return {
    category: category as Memory["category"],
    severity: severity as Memory["severity"],
    tags: coerceArray(input.tags),
    context: input.context ? String(input.context) : "",
    bad_code: input.bad_code ? String(input.bad_code) : "",
    better_solution: input.better_solution ? String(input.better_solution) : "",
    lesson,
  };
}

function updateStats(stats: MemoryStats, memory: Memory): MemoryStats {
  const next: MemoryStats = {
    level: stats.level,
    exp: stats.exp,
    weaknesses: { ...stats.weaknesses },
  };

  const key = memory.category || "Other";
  next.weaknesses[key] = (next.weaknesses[key] || 0) + 1;

  next.exp += 100;
  next.level = Math.max(1, Math.floor(next.exp / 500) + 1);

  return next;
}

export class MemoryManager {
  async loadDb(): Promise<MemoryDb> {
    const filePath = getDbPath();
    try {
      const text = await fs.readFile(filePath, "utf8");
      const parsed = JSON.parse(text) as MemoryDb;
      if (!parsed || parsed.version !== DB_VERSION) return { ...DEFAULT_DB };
      return {
        ...DEFAULT_DB,
        ...parsed,
        stats: {
          ...DEFAULT_DB.stats,
          ...(parsed.stats || {}),
          weaknesses: { ...(parsed.stats?.weaknesses || {}) },
        },
        memories: Array.isArray(parsed.memories) ? parsed.memories : [],
      };
    } catch (error) {
      if (error && typeof error === "object" && "code" in error) {
        const code = String((error as { code?: string }).code);
        if (code === "ENOENT") return { ...DEFAULT_DB };
      }
      return { ...DEFAULT_DB };
    }
  }

  async saveDb(db: MemoryDb) {
    const filePath = getDbPath();
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, JSON.stringify(db, null, 2), "utf8");
  }

  async saveMemory(aiJsonOutput: Record<string, unknown>) {
    const db = await this.loadDb();
    const base = normalizeMemory(aiJsonOutput);
    if (!base.lesson) return false;

    const newMemory: Memory = {
      id: `mem_${Date.now()}`,
      date: new Date().toISOString(),
      ...base,
    };

    db.memories.push(newMemory);
    db.stats = updateStats(db.stats, newMemory);
    await this.saveDb(db);
    return true;
  }

  async getTopWeaknesses(limit = 3): Promise<string> {
    const db = await this.loadDb();
    const sorted = Object.entries(db.stats.weaknesses)
      .sort(([, a], [, b]) => b - a)
      .slice(0, limit);

    if (!sorted.length) return "";

    return `User History Alert: User thường xuyên mắc lỗi về: ${sorted
      .map(([key]) => key)
      .join(", ")}. Hãy chú ý kỹ các pattern này.`;
  }

  async pickRandomMemory(): Promise<Memory | null> {
    const db = await this.loadDb();
    if (!db.memories.length) return null;
    const index = Math.floor(Math.random() * db.memories.length);
    return db.memories[index] ?? null;
  }

  async getStats(): Promise<MemoryDb> {
    const db = await this.loadDb();
    if (!Object.keys(db.stats.weaknesses).length && db.memories.length) {
      const weaknesses: Record<string, number> = {};
      for (const memory of db.memories) {
        const key = memory.category || "Other";
        weaknesses[key] = (weaknesses[key] || 0) + 1;
      }
      db.stats.weaknesses = weaknesses;
    }
    return db;
  }
}

export function extractJsonBlock(text: string): Record<string, unknown> | null {
  const fenced = text.match(/```json\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim();
  if (candidate) {
    try {
      return JSON.parse(candidate) as Record<string, unknown>;
    } catch {
      // fall through
    }
  }

  const firstBrace = text.indexOf("{");
  const lastBrace = text.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    const raw = text.slice(firstBrace, lastBrace + 1);
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return null;
    }
  }

  return null;
}
