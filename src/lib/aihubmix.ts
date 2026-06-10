import { readFile } from "fs/promises";
import path from "path";
import sharp from "sharp";
import { recordModelUsage, withModelOperation } from "@/services/model-usage";

type ProviderConfig = {
  name: "DeepSeek" | "XiaomiMiMo" | "SiliconFlow" | "AIhubmix";
  apiKey?: string;
  baseUrl: string;
  authHeader: "authorization-bearer" | "api-key";
};

const deepSeekProvider: ProviderConfig = {
  name: "DeepSeek",
  apiKey: process.env.DEEPSEEK_API_KEY,
  baseUrl: (process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/+$/, ""),
  authHeader: "authorization-bearer",
};
const xiaomiMiMoProvider: ProviderConfig = {
  name: "XiaomiMiMo",
  apiKey: process.env.MIMO_API_KEY,
  baseUrl: (process.env.MIMO_BASE_URL || "https://api.xiaomimimo.com/v1").replace(/\/+$/, ""),
  authHeader: "api-key",
};
const siliconFlowProvider: ProviderConfig = {
  name: "SiliconFlow",
  apiKey: process.env.SILICONFLOW_API_KEY,
  baseUrl: (process.env.SILICONFLOW_BASE_URL || "https://api.siliconflow.com/v1").replace(/\/+$/, ""),
  authHeader: "authorization-bearer",
};
const aihubmixProvider: ProviderConfig = {
  name: "AIhubmix",
  apiKey: process.env.AIHUBMIX_API_KEY,
  baseUrl: (process.env.AIHUBMIX_BASE_URL || "https://aihubmix.com/v1").replace(/\/+$/, ""),
  authHeader: "authorization-bearer",
};

export const aiProviderName = deepSeekProvider.apiKey
  ? "DeepSeek"
  : siliconFlowProvider.apiKey
    ? "SiliconFlow"
    : "AIhubmix";
const chatModel =
  process.env.DEEPSEEK_CHAT_MODEL ||
  process.env.SILICONFLOW_CHAT_MODEL ||
  process.env.AIHUBMIX_CHAT_MODEL ||
  "deepseek-v4-pro";
export const audioModel =
  process.env.MIMO_AUDIO_MODEL ||
  process.env.SILICONFLOW_AUDIO_MODEL ||
  process.env.AIHUBMIX_AUDIO_MODEL ||
  (process.env.MIMO_API_KEY ? "mimo-v2.5" : process.env.SILICONFLOW_API_KEY ? "moonshotai/Kimi-K2.6" : chatModel);
const configuredSwarmModel =
  process.env.DEEPSEEK_SWARM_MODEL ||
  process.env.SILICONFLOW_SWARM_MODEL ||
  process.env.AIHUBMIX_SWARM_MODEL ||
  "deepseek-v4-pro";
export const swarmModel = normalizeDeepSeekProModel(configuredSwarmModel);
export const ocrModel =
  process.env.MIMO_OCR_MODEL ||
  process.env.SILICONFLOW_OCR_MODEL ||
  process.env.AIHUBMIX_OCR_MODEL ||
  (process.env.MIMO_API_KEY ? "mimo-v2.5" : "Qwen/Qwen2.5-VL-7B-Instruct");
const transcribeModel =
  process.env.SILICONFLOW_TRANSCRIBE_MODEL ||
  process.env.AIHUBMIX_TRANSCRIBE_MODEL ||
  (process.env.SILICONFLOW_API_KEY ? "FunAudioLLM/SenseVoiceSmall" : undefined);
const requestTimeoutMs = Number(
  process.env.DEEPSEEK_REQUEST_TIMEOUT_MS ||
    process.env.SILICONFLOW_REQUEST_TIMEOUT_MS ||
    process.env.AIHUBMIX_REQUEST_TIMEOUT_MS ||
    120_000,
);
const longImageHeightThreshold = 3_200;
const imageSliceHeight = 3_000;
const imageSliceOverlap = 100;
const ocrSegmentConcurrency = Number(
  process.env.MIMO_OCR_CONCURRENCY || process.env.SILICONFLOW_OCR_CONCURRENCY || process.env.AIHUBMIX_OCR_CONCURRENCY || 1,
);

export function hasApiKey() {
  return Boolean(deepSeekProvider.apiKey || xiaomiMiMoProvider.apiKey || siliconFlowProvider.apiKey || aihubmixProvider.apiKey);
}

export function hasTranscriptionConfig() {
  return Boolean((siliconFlowProvider.apiKey || aihubmixProvider.apiKey) && transcribeModel);
}

export function hasMimoOcrConfig() {
  return Boolean(xiaomiMiMoProvider.apiKey && ocrModel && isXiaomiMiMoModel(ocrModel));
}

export function supportsChatAudio() {
  if (process.env.AI_CHAT_AUDIO_ENABLED === "true") return true;
  if (process.env.AI_CHAT_AUDIO_ENABLED === "false") return false;
  return Boolean(process.env.MIMO_API_KEY || (process.env.AIHUBMIX_API_KEY && !process.env.DEEPSEEK_API_KEY && !process.env.SILICONFLOW_API_KEY));
}

export function getAiProviderMissingConfigMessage(feature = "AI") {
  if (feature.includes("语音转写")) {
    return "SILICONFLOW_API_KEY 或 AIHUBMIX_API_KEY is not configured. 语音转写 不使用 mock 结果。";
  }
  const keyName = process.env.DEEPSEEK_API_KEY
    ? "DEEPSEEK_API_KEY"
    : process.env.SILICONFLOW_API_KEY
      ? "SILICONFLOW_API_KEY"
      : "DEEPSEEK_API_KEY、MIMO_API_KEY、SILICONFLOW_API_KEY 或 AIHUBMIX_API_KEY";
  return `${keyName} is not configured. ${feature} 不使用 mock 结果。`;
}

export async function readProjectDoc(fileName: string) {
  const docPath = path.join(process.cwd(), "..", fileName);
  return readFile(docPath, "utf8");
}

type ChatMessage =
  | { role: "system" | "user"; content: string }
  | {
      role: "user";
      content: Array<
        | { type: "text"; text: string }
        | { type: "input_audio"; input_audio: { data: string; format?: string } }
        | { type: "image_url"; image_url: { url: string; detail?: "low" | "high" | "auto" } }
      >;
    };

export async function chatCompletion(
  messages: ChatMessage[],
  model = chatModel,
  temperature = 0.7,
  timeoutMs = requestTimeoutMs,
) {
  const provider = resolveChatProvider(model);
  if (!provider.apiKey) {
    throw new Error(getAiProviderMissingConfigMessage("模型调用"));
  }

  const maxAttempts = 3;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const startedAt = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    let response: Response;
    try {
      response = await fetch(`${provider.baseUrl}/chat/completions`, {
        method: "POST",
        headers: buildAuthHeaders(provider, { "Content-Type": "application/json" }),
        body: JSON.stringify({
          model,
          messages,
          temperature,
        }),
        signal: controller.signal,
      });
    } catch (error) {
      clearTimeout(timeout);
      if (error instanceof Error && error.name === "AbortError") {
        throw new Error(`${provider.name} chat request timed out after ${timeoutMs / 1000}s`);
      }
      lastError = error;
      if (attempt < maxAttempts && isRetryableFetchError(error)) {
        await wait(1_200 * attempt);
        continue;
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }

    if (!response.ok) {
      const detail = await response.text();
      if (attempt < maxAttempts && isRetryableResponse(response.status)) {
        lastError = new Error(`${provider.name} chat request failed: ${response.status} ${detail}`);
        await wait(getRetryDelayMs(response, attempt));
        continue;
      }
      throw new Error(`${provider.name} chat request failed: ${response.status} ${detail}`);
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
      };
    };

    const message = data.choices?.[0]?.message;
    const content = message?.content || (provider.name === "XiaomiMiMo" ? message?.reasoning_content : undefined);
    if (!content) {
      throw new Error(`${provider.name} chat response did not include message content`);
    }

    recordModelUsage({
      model,
      promptTokens: data.usage?.prompt_tokens,
      completionTokens: data.usage?.completion_tokens,
      totalTokens: data.usage?.total_tokens,
      durationMs: Date.now() - startedAt,
      attempts: attempt,
    });

    return content;
  }

  throw lastError instanceof Error ? lastError : new Error(`${provider.name} chat request failed`);
}

function isRetryableFetchError(error: unknown) {
  if (!(error instanceof Error)) return false;
  return /fetch failed|network|terminated|socket|ECONNRESET|ETIMEDOUT/i.test(error.message);
}

function isRetryableResponse(status: number) {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

function getRetryDelayMs(response: Response, attempt: number) {
  const retryAfter = response.headers.get("retry-after");
  const retryAfterSeconds = retryAfter ? Number(retryAfter) : 0;
  if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0) {
    return retryAfterSeconds * 1_000;
  }
  return statusBackoffMs(response.status, attempt);
}

function statusBackoffMs(status: number, attempt: number) {
  if (status === 429) return 8_000 * attempt;
  return 2_000 * attempt;
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildAuthHeaders(provider: ProviderConfig, headers: Record<string, string> = {}) {
  if (!provider.apiKey) return headers;
  if (provider.authHeader === "api-key") {
    return { ...headers, "api-key": provider.apiKey };
  }
  return { ...headers, Authorization: `Bearer ${provider.apiKey}` };
}

function resolveChatProvider(model: string): ProviderConfig {
  if (xiaomiMiMoProvider.apiKey && isXiaomiMiMoModel(model)) return xiaomiMiMoProvider;
  if (deepSeekProvider.apiKey && isDeepSeekDirectModel(model)) return deepSeekProvider;
  if (siliconFlowProvider.apiKey && isSiliconFlowNativeModel(model)) return siliconFlowProvider;
  if (aihubmixProvider.apiKey) return aihubmixProvider;
  if (deepSeekProvider.apiKey) return deepSeekProvider;
  if (siliconFlowProvider.apiKey) return siliconFlowProvider;
  return aihubmixProvider;
}

function resolveTranscriptionProvider(): ProviderConfig {
  if (siliconFlowProvider.apiKey) return siliconFlowProvider;
  return aihubmixProvider;
}

function isDeepSeekDirectModel(model: string) {
  return model.startsWith("deepseek-") && !model.startsWith("deepseek-ai/");
}

function isXiaomiMiMoModel(model: string) {
  return model.startsWith("mimo-") || model.startsWith("xiaomi-mimo-");
}

function isSiliconFlowNativeModel(model: string) {
  return model.includes("/") || model.startsWith("Qwen") || model.startsWith("moonshotai/");
}

function normalizeDeepSeekProModel(model: string) {
  if (model === "deepseek-v4-flash") return "deepseek-v4-pro";
  if (model === "deepseek-ai/DeepSeek-V4-Flash") return "deepseek-ai/DeepSeek-V4-Pro";
  return model;
}

export async function buildInputAudioBlock(file: File) {
  const audioBase64 = Buffer.from(await file.arrayBuffer()).toString("base64");
  const provider = resolveChatProvider(audioModel);
  const mimeType = getAudioMimeType(file);
  if (provider.name === "XiaomiMiMo") {
    return {
      type: "input_audio" as const,
      input_audio: {
        data: `data:${mimeType};base64,${audioBase64}`,
      },
    };
  }
  return {
    type: "input_audio" as const,
    input_audio: {
      data: audioBase64,
      format: getAudioFormat(file),
    },
  };
}

export async function analyzeTranscribedAudioTone({
  transcript,
  context,
  mode,
}: {
  transcript: string;
  context: string;
  mode: "self" | "relationship";
}) {
  const cleanedTranscript = transcript.trim();
  if (!cleanedTranscript) return "";

  return withModelOperation(`transcribed_audio_reasoning:${mode}`, () =>
    chatCompletion(
      [
        {
          role: "system",
          content: `你是语音转写后的表达线索分析 Agent。

你不能读取原始音频，只能读取转写文本。你可以分析口语文本中的停顿标记、重复、改口、犹豫、强调词、责任归因、证据选择和立场变化。

严格规则：
- 不得声称自己听见了真实音色、真实语速、真实音量或真实情绪。
- 不得把转写文本中的口语现象包装成确定的声学判断。
- 涉及语气、停顿、情绪强度的结论必须标注证据来源和强弱；如果它与语义内容、前后文和重复模式相互支持，可以作为中高置信的性格倾向或互动风格线索。
- 输出给后续 Agent 使用，不面向用户，必须保留证据和限制。

请用 Markdown 输出：
## 转写文本可用线索
## 可能的表达语气与立场线索
## 证据
## 反证与限制`,
        },
        {
          role: "user",
          content: [
            `分析模式：${mode === "self" ? "看见自己的逻辑" : "看清一段关系"}`,
            "上下文：",
            context,
            "语音转写：",
            cleanedTranscript,
          ].join("\n\n"),
        },
      ],
      audioModel,
      0.25,
    ),
  );
}

export type ChatMaterialExtractionResult = {
  text: string;
  imageCount: number;
  segmentCount: number;
  failedSegments: Array<{
    imageIndex: number;
    imageName: string;
    segmentIndex: number;
    segmentTotal: number;
    reason: string;
  }>;
};

export async function extractChatMaterialFromImages(images: File[]): Promise<ChatMaterialExtractionResult> {
  if (!images.length) {
    return {
      text: "",
      imageCount: 0,
      segmentCount: 0,
      failedSegments: [],
    };
  }

  const extractionJobs: Array<{
    imageIndex: number;
    imageName: string;
    segment: Awaited<ReturnType<typeof prepareImageSegments>>[number];
  }> = [];

  for (const [imageIndex, image] of images.entries()) {
    const segments = await prepareImageSegments(image);
    for (const segment of segments) {
      extractionJobs.push({
        imageIndex,
        imageName: image.name,
        segment,
      });
    }
  }

  const failedSegments: ChatMaterialExtractionResult["failedSegments"] = [];
  const extractedSegments = await runLimited(extractionJobs, ocrSegmentConcurrency, async (job) => {
    try {
      return await extractSingleImageSegment(job.imageIndex, job.imageName, job.segment);
    } catch (error) {
      failedSegments.push({
        imageIndex: job.imageIndex,
        imageName: job.imageName,
        segmentIndex: job.segment.index,
        segmentTotal: job.segment.total,
        reason: error instanceof Error ? error.message : String(error),
      });
      return buildFailedImageSegmentPlaceholder(job.imageIndex, job.imageName, job.segment);
    }
  });

  const text = extractedSegments
    .map((text, index) => {
      const job = extractionJobs[index];
      return [
        `## 图片 ${job.imageIndex + 1} / 第 ${job.segment.index + 1} 段，共 ${job.segment.total} 段`,
        `文件：${job.imageName}`,
        `纵向范围：${job.segment.top}-${job.segment.bottom}px`,
        cleanExtractedChatMaterial(text),
      ].join("\n\n");
    })
    .join("\n\n---\n\n");

  return {
    text,
    imageCount: images.length,
    segmentCount: extractionJobs.length,
    failedSegments,
  };
}

function cleanExtractedChatMaterial(text: string) {
  return text
    .replace(/!\[\]\(page=\d+,bbox=\[[^\]]+\]\)\s*/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function buildFailedImageSegmentPlaceholder(
  imageIndex: number,
  imageName: string,
  segment: Awaited<ReturnType<typeof prepareImageSegments>>[number],
) {
  return [
    "### 可见时间",
    "无法可靠识别",
    "",
    "### 可见话轮",
    `1. [系统] 图片 ${imageIndex + 1}（${imageName}）第 ${segment.index + 1} / ${segment.total} 段读取失败，无法可靠识别。`,
    "",
    "### 非文字消息",
    "- 无法可靠识别",
    "",
    "### 无法识别或不确定",
    "- 当前分段 OCR 失败，后续分析不得据此补写聊天内容。",
  ].join("\n");
}

async function extractSingleImageSegment(
  imageIndex: number,
  imageName: string,
  segment: Awaited<ReturnType<typeof prepareImageSegments>>[number],
) {
  const segmentDescription =
    segment.total > 1
      ? `图片 ${imageIndex + 1}（${imageName}）是长截图的一部分：第 ${segment.index + 1} 段，共 ${segment.total} 段。请只抽取本段可见内容，不要推测前后段缺失内容。`
      : `图片 ${imageIndex + 1}（${imageName}）。`;

  return withModelOperation(`ocr_segment:${imageIndex + 1}.${segment.index + 1}`, () =>
    chatCompletion(
      [
        {
          role: "user",
          content: [
          {
            type: "text",
            text: `${segmentDescription}

请对这段聊天截图做材料抽取。你的任务不是关系分析，而是把后续分析需要的可见材料尽量完整提取出来。

严格规则：
- 只能抽取图片中真实可见的内容，不得补写、改写、脑补或生成聊天剧情。
- 看不清就写“无法可靠识别”，不要猜。
- 如果本段不是聊天截图，必须说明“该图片不像聊天截图”，并描述可见内容。
- 如果没有足够可读文字，不要生成虚构话轮。
- 如果本段包含长文字气泡，要尽量逐句保留原文；看不清的部分用“无法可靠识别”标注。

必须提取：
1. 截图中可见的聊天文字。
2. 说话人位置：左侧/右侧/系统消息/无法判断。
3. 时间顺序和明显的系统时间。
4. 非文字消息：表情包、贴纸、图片、动图、语音气泡、撤回提示、转账/红包/位置/文件等。
5. 对表情包或贴纸做可见描述：画面内容、文字内容、表情姿态、可能的对话功能。

非文字消息说明规则：
- 只描述可见内容，不要猜测真实意图。
- 可以给“可能的对话功能”，但必须用低确定性表达，例如“可能用于缓和/拒绝/讽刺/结束话题/回避正面回应/表达亲近”。
- 如果表情包文字或画面看不清，必须标注“不确定”。
- 不要忽略表情包，因为它可能承担关系互动功能。

请用 Markdown 输出：

### 可见时间

### 可见话轮
1. [左侧/右侧/系统] 文字或消息描述

### 非文字消息
- [左侧/右侧] 类型：表情包/贴纸/图片/语音等；可见内容：；可能的对话功能：；不确定性：

### 无法识别或不确定`,
          },
          {
            type: "image_url",
            image_url: {
              url: `data:${segment.mime};base64,${segment.base64}`,
              detail: "high",
            },
          },
          ],
        },
      ],
      ocrModel,
      0.05,
    ),
  );
}

async function runLimited<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
) {
  const results: R[] = new Array(items.length);
  const limit = Math.max(1, Math.min(concurrency, items.length));
  let nextIndex = 0;

  async function runWorker() {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await worker(items[index], index);
    }
  }

  await Promise.all(Array.from({ length: limit }, runWorker));
  return results;
}

async function prepareImageSegments(image: File) {
  const arrayBuffer = await image.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const metadata = await sharp(buffer).metadata();
  const width = metadata.width || 0;
  const height = metadata.height || 0;

  if (!width || !height || height <= longImageHeightThreshold) {
    return [
      {
        index: 0,
        total: 1,
        top: 0,
        bottom: height || 0,
        mime: image.type || "image/jpeg",
        base64: buffer.toString("base64"),
      },
    ];
  }

  const segments: Array<{
    index: number;
    total: number;
    top: number;
    bottom: number;
    mime: string;
    base64: string;
  }> = [];
  let top = 0;

  while (top < height) {
    const segmentHeight = Math.min(imageSliceHeight, height - top);
    const segmentBuffer = await sharp(buffer)
      .extract({ left: 0, top, width, height: segmentHeight })
      .jpeg({ quality: 84 })
      .toBuffer();

    segments.push({
      index: segments.length,
      total: 0,
      top,
      bottom: top + segmentHeight,
      mime: "image/jpeg",
      base64: segmentBuffer.toString("base64"),
    });

    if (top + segmentHeight >= height) break;
    top += imageSliceHeight - imageSliceOverlap;
  }

  return segments.map((segment) => ({ ...segment, total: segments.length }));
}

function getAudioFormat(file: File) {
  const source = `${file.type} ${file.name}`.toLowerCase();
  if (source.includes("wav")) return "wav";
  if (source.includes("mpeg") || source.includes("mp3")) return "mp3";
  if (source.includes("flac")) return "flac";
  if (source.includes("ogg")) return "ogg";
  if (source.includes("mp4") || source.includes("m4a")) return "m4a";
  return "wav";
}

function getAudioMimeType(file: File) {
  if (file.type) return file.type;
  const format = getAudioFormat(file);
  if (format === "mp3") return "audio/mpeg";
  if (format === "m4a") return "audio/mp4";
  if (format === "flac") return "audio/flac";
  if (format === "ogg") return "audio/ogg";
  return "audio/wav";
}

export async function transcribeAudio(file: File) {
  const provider = resolveTranscriptionProvider();
  if (!provider.apiKey) {
    throw new Error(getAiProviderMissingConfigMessage("语音转写"));
  }

  const formData = new FormData();
  formData.append("file", file);
  if (!transcribeModel) {
    throw new Error("SILICONFLOW_TRANSCRIBE_MODEL or AIHUBMIX_TRANSCRIBE_MODEL is not configured");
  }
  formData.append("model", transcribeModel);
  formData.append("language", "zh");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), requestTimeoutMs);

  let response: Response;
  try {
    response = await fetch(`${provider.baseUrl}/audio/transcriptions`, {
      method: "POST",
      headers: buildAuthHeaders(provider),
      body: formData,
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error(`${provider.name} transcription request timed out after ${requestTimeoutMs / 1000}s`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`${provider.name} transcription request failed: ${response.status} ${detail}`);
  }

  const data = (await response.json()) as { text?: string };
  if (!data.text) {
    throw new Error(`${provider.name} transcription response did not include text`);
  }

  return data.text;
}
