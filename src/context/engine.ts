import fs from "node:fs/promises";
import path from "node:path";

type Snippet = {
  symbol: string;
  filePath: string;
  lineStart: number;
  lineEnd: number;
  content: string;
};

type ContextResult = {
  symbols: string[];
  snippets: Snippet[];
};

const DEFAULT_EXTS = new Set([".ts", ".tsx", ".js", ".jsx", ".mts", ".cts"]);

const KEYWORDS = new Set([
  "if",
  "for",
  "while",
  "switch",
  "return",
  "function",
  "class",
  "const",
  "let",
  "var",
  "new",
  "await",
  "try",
  "catch",
  "finally",
  "throw",
  "case",
  "default",
  "typeof",
  "instanceof",
  "in",
  "of",
  "as",
  "extends",
  "implements",
  "interface",
  "type",
  "enum",
  "import",
  "export",
  "from",
  "async",
  "yield",
  "get",
  "set",
]);

function isCodeFile(filePath: string) {
  return DEFAULT_EXTS.has(path.extname(filePath));
}

async function listFiles(dir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const files: string[] = [];
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (["node_modules", ".git", "dist"].includes(entry.name)) continue;
        files.push(...(await listFiles(fullPath)));
        continue;
      }
      if (isCodeFile(fullPath)) files.push(fullPath);
    }

    return files;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error) {
      const code = String((error as { code?: string }).code);
      if (code === "ENOENT" || code === "ENOTDIR") return [];
    }
    throw error;
  }
}

function extractAddedLines(diff: string) {
  return diff
    .split("\n")
    .filter((line) => line.startsWith("+") && !line.startsWith("+++"))
    .map((line) => line.slice(1));
}

function extractSymbols(lines: string[]) {
  const symbols = new Set<string>();

  const callRegex = /(^|[^.\w$])([A-Za-z_$][\w$]*)\s*\(/g;
  const typeRegex = /\b(?:as|extends|implements|:|<)\s*([A-Za-z_$][\w$]*)/g;

  for (const line of lines) {
    for (const match of line.matchAll(callRegex)) {
      const name = match[2];
      if (name && !KEYWORDS.has(name)) symbols.add(name);
    }
    for (const match of line.matchAll(typeRegex)) {
      const name = match[1];
      if (name && !KEYWORDS.has(name)) symbols.add(name);
    }
  }

  return Array.from(symbols).filter((s) => s.length > 1);
}

function findSnippetForSymbol(
  symbol: string,
  filePath: string,
  content: string,
): Snippet | null {
  const lines = content.split("\n");

  const patterns = [
    new RegExp(`\\bfunction\\s+${symbol}\\b`),
    new RegExp(`\\bclass\\s+${symbol}\\b`),
    new RegExp(`\\binterface\\s+${symbol}\\b`),
    new RegExp(`\\btype\\s+${symbol}\\b`),
    new RegExp(`\\benum\\s+${symbol}\\b`),
    new RegExp(`\\bconst\\s+${symbol}\\b`),
    new RegExp(`\\blet\\s+${symbol}\\b`),
    new RegExp(`\\b${symbol}\\s*\\(`),
    new RegExp(`\\b${symbol}\\s*:\\s*\\([^)]*\\)\\s*=>`),
  ];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (patterns.some((pattern) => pattern.test(line))) {
      const start = Math.max(0, i - 5);
      const end = Math.min(lines.length, i + 12);
      const snippet = lines.slice(start, end).join("\n");
      return {
        symbol,
        filePath,
        lineStart: start + 1,
        lineEnd: end,
        content: snippet,
      };
    }
  }

  return null;
}

export async function buildContext(
  diff: string,
  sourceRoot: string,
): Promise<ContextResult> {
  const addedLines = extractAddedLines(diff);
  const symbols = extractSymbols(addedLines);
  if (symbols.length === 0) return { symbols: [], snippets: [] };

  const files = await listFiles(sourceRoot);
  const snippets: Snippet[] = [];

  for (const symbol of symbols) {
    for (const filePath of files) {
      if (snippets.length >= 20) break;
      const content = await fs.readFile(filePath, "utf8");
      const snippet = findSnippetForSymbol(symbol, filePath, content);
      if (snippet) {
        snippets.push(snippet);
        break;
      }
    }
  }

  return { symbols, snippets };
}

export function formatContext(result: ContextResult, repoRoot: string) {
  if (result.snippets.length === 0) return "(Không tìm thấy context liên quan)";

  return result.snippets
    .map((snippet, index) => {
      const relative = path.relative(repoRoot, snippet.filePath);
      return [
        `### Related #${index + 1}: ${snippet.symbol}`,
        `File: ${relative} (L${snippet.lineStart}-L${snippet.lineEnd})`,
        "```ts",
        snippet.content,
        "```",
      ].join("\n");
    })
    .join("\n\n");
}
