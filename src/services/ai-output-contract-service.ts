import { recordOutputContractEvent } from "./model-usage";

export type AiOutputContractIssue = {
  phase: "extract" | "parse" | "validate" | "repair";
  message: string;
  position?: number;
  line?: number;
  column?: number;
  preview: string;
  rawPreview: string;
};

export class AiOutputContractError extends Error {
  issue: AiOutputContractIssue;

  constructor(issue: AiOutputContractIssue) {
    super(issue.message);
    this.name = "AiOutputContractError";
    this.issue = issue;
  }
}

export function isAiOutputContractError(error: unknown): error is AiOutputContractError {
  return error instanceof AiOutputContractError;
}

export function parseJsonContract<T>(content: string, context?: { operation?: string }): T {
  const raw = content || "";
  const candidate = extractJsonObjectCandidate(raw);
  const sanitized = sanitizeJsonControlCharacters(candidate);

  try {
    return JSON.parse(sanitized) as T;
  } catch (error) {
    const issue = buildParseIssue(error, sanitized, raw, context?.operation);
    recordOutputContractEvent({
      operation: context?.operation,
      phase: issue.phase,
      message: issue.message,
      line: issue.line,
      column: issue.column,
      preview: issue.preview,
    });
    if (process.env.NODE_ENV !== "production") {
      console.warn("[ai-output-contract] parse failed", JSON.stringify(issue));
    }
    throw new AiOutputContractError(issue);
  }
}

export function getJsonRepairSystemPrompt() {
  return [
    "你是 AI 输出契约修复器。",
    "你的唯一任务是把用户提供的内容修成一个合法 JSON 对象。",
    "不得新增事实，不得改写字段含义，不得输出解释、Markdown、代码围栏或自然语言前后缀。",
    "如果原文中有未转义换行、中文引号、控制字符、遗漏逗号、遗漏冒号或多余注释，只修复格式。",
    "只输出修复后的 JSON。",
  ].join("\n");
}

export function buildContractRepairInstruction(issue?: AiOutputContractIssue) {
  const issueText = issue
    ? `\n上一次失败位置：line ${issue.line || "?"}, column ${issue.column || "?"}。错误：${issue.message}。附近内容：${issue.preview}`
    : "";
  return `你刚才的输出违反了结构化输出契约。请基于同一材料重新输出完整合法 JSON。字段名、冒号、逗号、字符串引号必须严格合法，不要输出任何解释性前后缀。${issueText}`;
}

export function describeAiOutputContractError(error: unknown) {
  if (error instanceof AiOutputContractError) {
    const { issue } = error;
    return `${issue.message}; preview=${issue.preview}`;
  }
  return error instanceof Error ? error.message : String(error);
}

export function recordContractValidationIssue({
  operation,
  message,
  preview,
}: {
  operation?: string;
  message: string;
  preview?: string;
}) {
  recordOutputContractEvent({
    operation,
    phase: "validate",
    message,
    preview: preview || "",
  });
  if (process.env.NODE_ENV !== "production") {
    console.warn(
      "[ai-output-contract] validation failed",
      JSON.stringify({ operation, message, preview: preview || "" }),
    );
  }
}

function extractJsonObjectCandidate(content: string) {
  const withoutFence = stripMarkdownFence(content.trim());
  const firstBrace = withoutFence.indexOf("{");
  if (firstBrace === -1) {
    throw new AiOutputContractError({
      phase: "extract",
      message: `Agent response did not contain JSON object`,
      preview: withoutFence.slice(0, 220),
      rawPreview: content.slice(0, 220),
    });
  }

  let inString = false;
  let escaped = false;
  let depth = 0;

  for (let index = firstBrace; index < withoutFence.length; index += 1) {
    const char = withoutFence[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (char === "\\") {
      escaped = true;
      continue;
    }
    if (char === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        return withoutFence.slice(firstBrace, index + 1);
      }
    }
  }

  throw new AiOutputContractError({
    phase: "extract",
    message: "Agent response contained an unfinished JSON object",
    preview: withoutFence.slice(Math.max(0, firstBrace - 40), firstBrace + 220),
    rawPreview: content.slice(0, 220),
  });
}

function stripMarkdownFence(value: string) {
  const match = value.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : value;
}

function sanitizeJsonControlCharacters(value: string) {
  let result = "";
  let inString = false;
  let escaped = false;

  for (const char of value) {
    if (escaped) {
      result += char;
      escaped = false;
      continue;
    }
    if (char === "\\") {
      result += char;
      escaped = true;
      continue;
    }
    if (char === '"') {
      result += char;
      inString = !inString;
      continue;
    }
    if (inString && /[\u0000-\u001f]/.test(char)) {
      result += " ";
      continue;
    }
    result += char;
  }

  return result;
}

function buildParseIssue(
  error: unknown,
  candidate: string,
  raw: string,
  operation?: string,
): AiOutputContractIssue {
  const message = error instanceof Error ? error.message : String(error);
  const position = extractErrorPosition(message);
  const location: { line?: number; column?: number } = Number.isFinite(position)
    ? getLineColumn(candidate, position)
    : {};
  const preview = Number.isFinite(position)
    ? candidate.slice(Math.max(0, position - 70), Math.min(candidate.length, position + 70))
    : candidate.slice(0, 220);

  return {
    phase: "parse",
    message: operation ? `${operation}: ${message}` : message,
    position: Number.isFinite(position) ? position : undefined,
    line: location.line,
    column: location.column,
    preview,
    rawPreview: raw.slice(0, 220),
  };
}

function extractErrorPosition(message: string) {
  const match = message.match(/position (\d+)/i);
  return match ? Number(match[1]) : NaN;
}

function getLineColumn(value: string, position: number) {
  const before = value.slice(0, position);
  const lines = before.split("\n");
  return {
    line: lines.length,
    column: lines[lines.length - 1].length + 1,
  };
}
