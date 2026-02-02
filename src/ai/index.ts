import {
    GEMINI_API_KEY,
    GROQ_API_KEY,
    MISTRAL_API_KEY,
    OPENAI_API_KEY,
    TOGETHER_API_KEY,
} from "../constants/token.js";

type ProviderCall = (prompt: string, model: string) => Promise<string>;

type ProviderSpec = {
    name: string;
    models: string[];
    hasKey: () => boolean;
    call: ProviderCall;
};

type AttemptError = {
    provider: string;
    model: string;
    message: string;
};

function requireEnv(key: string) {
    const value = process.env[key];
    if (!value) throw new Error(`${key} is not set`);
    return value;
}

async function fetchJson(url: string, init: RequestInit) {
    const res = await fetch(url, init);
    const body = await res.json().catch(() => undefined);
    if (!res.ok) {
        const message = body?.error?.message || body?.message || res.statusText;
        throw new Error(message || "Request failed");
    }
    return body;
}

const geminiCall: ProviderCall = async (prompt, model) => {
    const apiKey = requireEnv(GEMINI_API_KEY);
    const json = await fetchJson(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
            }),
        },
    );
    const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error("Empty response");
    return text;
};

const openaiCompatibleCall = (
    baseUrl: string,
    apiKeyEnv: string,
): ProviderCall => {
    return async (prompt, model) => {
        const apiKey = requireEnv(apiKeyEnv);
        const json = await fetchJson(`${baseUrl}/chat/completions`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
                model,
                messages: [{ role: "user", content: prompt }],
                temperature: 0.2,
            }),
        });
        const text = json?.choices?.[0]?.message?.content;
        if (!text) throw new Error("Empty response");
        return text;
    };
};

const openaiCall: ProviderCall = async (prompt, model) => {
    const apiKey = requireEnv(OPENAI_API_KEY);
    const json = await fetchJson("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
            model,
            messages: [{ role: "user", content: prompt }],
            temperature: 0.2,
        }),
    });
    const text = json?.choices?.[0]?.message?.content;
    if (!text) throw new Error("Empty response");
    return text;
};

const providers: ProviderSpec[] = [
    {
        name: "gemini",
        models: [
            "gemini-1.5-flash",
            "gemini-1.5-flash-8b",
            "gemini-1.5-pro",
            "gemini-3-flash-preview",
        ],
        hasKey: () => Boolean(process.env[GEMINI_API_KEY]),
        call: geminiCall,
    },
    {
        name: "groq",
        models: ["llama-3.1-8b-instant", "llama-3.1-70b-versatile"],
        hasKey: () => Boolean(process.env[GROQ_API_KEY]),
        call: openaiCompatibleCall(
            "https://api.groq.com/openai/v1",
            GROQ_API_KEY,
        ),
    },
    {
        name: "mistral",
        models: ["mistral-small-latest", "mistral-medium-latest"],
        hasKey: () => Boolean(process.env[MISTRAL_API_KEY]),
        call: openaiCompatibleCall(
            "https://api.mistral.ai/v1",
            MISTRAL_API_KEY,
        ),
    },
    {
        name: "together",
        models: ["meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo"],
        hasKey: () => Boolean(process.env[TOGETHER_API_KEY]),
        call: openaiCompatibleCall(
            "https://api.together.xyz/v1",
            TOGETHER_API_KEY,
        ),
    },
    {
        name: "openai",
        models: ["gpt-4o-mini", "gpt-3.5-turbo"],
        hasKey: () => Boolean(process.env[OPENAI_API_KEY]),
        call: openaiCall,
    },
];

export async function askAI(prompt: string) {
    const attempts: AttemptError[] = [];

    for (const provider of providers) {
        if (!provider.hasKey()) continue;
        for (const model of provider.models) {
            try {
                const text = await provider.call(prompt, model);
                return text;
            } catch (error) {
                const message =
                    error instanceof Error ? error.message : String(error);
                attempts.push({ provider: provider.name, model, message });
            }
        }
    }

    const details = attempts
        .map((a) => `- ${a.provider}/${a.model}: ${a.message}`)
        .join("\n");
    const reason = details ? `\n${details}` : "\nNo API keys were provided.";
    throw new Error(`All models failed.${reason}`);
}

type PrPromptOptions = {
    diff: string;
    target: string;
    source: string;
    stack?: string;
    ticketInfo?: string;
    relatedCode?: string;
    rules?: string;
    memory?: string;
    memoryAlert?: string;
    deep?: boolean;
    isStatMode?: boolean;
};

export function generatePrPrompt(options: PrPromptOptions) {
    const {
        diff,
        target,
        source,
        stack,
        ticketInfo,
        relatedCode,
        rules,
        memory,
        memoryAlert,
        deep,
        isStatMode,
    } = options;

    return `
ROLE: Bạn là Senior Code Reviewer chuyên về ${stack || "TypeScript/NodeJS"}.
CONTEXT: Tôi đang chuẩn bị merge code từ nhánh '${source}' vào '${target}'.
TASK: Hãy thực hiện Pull Request Review cho diff bên dưới.

GOAL (Ticket/Requirement):
${ticketInfo || "(Không có thông tin ticket)"}

FOCUS:
1. Architecture: Các thay đổi này có phá vỡ cấu trúc hiện tại của '${target}' không?
2. Logic: Tìm các lỗi logic nghiệp vụ trong toàn bộ tính năng.
3. Security: Có lộ key hay lỗ hổng bảo mật nào không?
4. Quality: Đề xuất test cần bổ sung, lỗi cạnh (edge cases).

IGNORE: Bỏ qua các lỗi formatting nhỏ (space, tab).

DIFF NOTE: ${isStatMode ? "Diff quá lớn nên chỉ gửi file summary (diff --stat)." : "Đây là full diff (triple-dot)."}

GIT DIFF:
${diff}

RELATED CODE (auto-collected):
${relatedCode || "(Không tìm thấy context liên quan)"}

MY RULES (Personal Coding Standard):
${rules || "(Không có rules)"}

PAST LESSONS / CHECKLIST (optional):
${memory || "(Không có checklist)"}

PERSONAL WEAKNESS SIGNALS (auto):
${memoryAlert || "(Không có dữ liệu lịch sử)"}

OUTPUT FORMAT (Markdown):
- ## Summary
- ## Architecture
- ## Logic
- ## Security
- ## Tests & Edge Cases
- ## Risks
- ## Follow-ups

Sau khi review xong, hãy tóm tắt 1 bài học quan trọng nhất từ lỗi sai dưới dạng JSON block trong fenced code \`\`\`json \`\`\`, format:
{ "category": string, "severity": "High|Medium|Low", "tags": string[], "bad_code": string, "lesson": string }

${deep ? "Yêu cầu review rất kỹ, ưu tiên phát hiện bug tiềm ẩn và rủi ro production." : ""}
`;
}
