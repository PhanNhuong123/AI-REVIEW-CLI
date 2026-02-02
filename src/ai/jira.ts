import { JIRA_API_TOKEN, JIRA_EMAIL } from "../constants/jira.js";

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

type JiraCacheEntry = {
  fetchedAt: number;
  data: JiraTicketInfo;
};

type JiraCache = {
  version: number;
  entries: Record<string, JiraCacheEntry>;
};

export type JiraTicketInfo = {
  url: string;
  issueKey: string;
  summary: string;
  description: string;
  labels: string[];
};

const CACHE_VERSION = 1;
const CACHE_TTL_MS = 60 * 60 * 1000;

function getCacheFilePath() {
  return path.join(os.homedir(), ".ai-review-cli", "cache", "jira.json");
}

async function readCache(): Promise<JiraCache> {
  const cachePath = getCacheFilePath();
  try {
    const text = await fs.readFile(cachePath, "utf8");
    const parsed = JSON.parse(text) as JiraCache;
    if (!parsed || parsed.version !== CACHE_VERSION || !parsed.entries) {
      return { version: CACHE_VERSION, entries: {} };
    }
    return parsed;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error) {
      const code = String((error as { code?: string }).code);
      if (code === "ENOENT") return { version: CACHE_VERSION, entries: {} };
    }
    return { version: CACHE_VERSION, entries: {} };
  }
}

async function writeCache(cache: JiraCache) {
  const cachePath = getCacheFilePath();
  await fs.mkdir(path.dirname(cachePath), { recursive: true });
  await fs.writeFile(cachePath, JSON.stringify(cache, null, 2), "utf8");
}

function requireEnv(key: string) {
  const value = process.env[key];
  if (!value) throw new Error(`${key} is not set`);
  return value;
}

function getAuthHeader() {
  const token = requireEnv(JIRA_API_TOKEN);
  const email = process.env[JIRA_EMAIL];
  if (email) {
    const encoded = Buffer.from(`${email}:${token}`).toString("base64");
    return `Basic ${encoded}`;
  }
  return `Bearer ${token}`;
}

export function extractIssueKey(value: string) {
  const match = value.match(/[A-Z][A-Z0-9]+-\d+/i);
  return match ? match[0].toUpperCase() : "";
}

export function isJiraTicketUrl(value: string) {
  try {
    const url = new URL(value);
    return Boolean(url.host) && Boolean(extractIssueKey(url.pathname));
  } catch {
    return false;
  }
}

export function buildJiraTicketUrl(baseUrl: string, issueKey: string) {
  const normalized = baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
  return `${normalized}/browse/${issueKey}`;
}

function buildCacheKey(url: URL, issueKey: string) {
  return `${url.origin}/browse/${issueKey}`;
}

async function fetchJson(url: string, init: RequestInit) {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => undefined);
  if (!res.ok) {
    const message = body?.errorMessages?.[0] || body?.message || res.statusText;
    throw new Error(message || "Request failed");
  }
  return body;
}

function adfToText(node: unknown): string {
  if (!node) return "";
  if (Array.isArray(node)) {
    return node
      .map((item) => adfToText(item))
      .filter(Boolean)
      .join("\n");
  }

  if (typeof node === "string") return node;
  if (typeof node !== "object") return "";

  const typed = node as { type?: string; text?: string; content?: unknown[] };
  const type = typed.type;
  const content = typed.content ?? [];

  switch (type) {
    case "text":
      return typed.text ?? "";
    case "hardBreak":
      return "\n";
    case "paragraph":
    case "heading":
      return `${adfToText(content)}\n`;
    case "bulletList":
      return content
        .map((item) => `- ${adfToText(item)}`)
        .filter(Boolean)
        .join("\n");
    case "orderedList":
      return content
        .map((item, index) => `${index + 1}. ${adfToText(item)}`)
        .filter(Boolean)
        .join("\n");
    case "listItem":
      return adfToText(content);
    case "codeBlock":
      return adfToText(content);
    default:
      return adfToText(content);
  }
}

function normalizeText(text: string) {
  return text.replace(/\n{3,}/g, "\n\n").trim();
}

function formatTicketInfo(info: JiraTicketInfo) {
  const labels = info.labels.length ? info.labels.join(", ") : "(no labels)";
  const description = info.description || "(No description)";
  return [
    `Jira: ${info.issueKey}`,
    `Summary: ${info.summary || "(No summary)"}`,
    `Labels: ${labels}`,
    "Description:",
    description,
  ].join("\n");
}

export async function getJiraTicketText(urlText: string): Promise<string> {
  const url = new URL(urlText);
  const issueKey = extractIssueKey(url.pathname);
  if (!issueKey) return urlText;

  const cacheKey = buildCacheKey(url, issueKey);
  const cache = await readCache();
  const cached = cache.entries[cacheKey];
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return formatTicketInfo(cached.data);
  }

  const apiUrl = `${url.origin}/rest/api/3/issue/${issueKey}?fields=summary,description,labels`;
  const json = await fetchJson(apiUrl, {
    method: "GET",
    headers: {
      Accept: "application/json",
      Authorization: getAuthHeader(),
    },
  });

  const summary = String(json?.fields?.summary ?? "").trim();
  const labels = Array.isArray(json?.fields?.labels)
    ? json.fields.labels.map((label: unknown) => String(label))
    : [];
  const rawDescription = json?.fields?.description;
  const description = normalizeText(adfToText(rawDescription));

  const info: JiraTicketInfo = {
    url: urlText,
    issueKey,
    summary,
    description,
    labels,
  };

  cache.entries[cacheKey] = { fetchedAt: Date.now(), data: info };
  await writeCache(cache);

  return formatTicketInfo(info);
}
