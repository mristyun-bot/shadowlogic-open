import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

loadLocalEnv();

const root = "/Users/yun/Documents/luojichanpin";
const baseUrl = process.env.REGRESSION_BASE_URL || "http://localhost:3000";
const mode = process.argv.includes("--execute") ? "execute" : "dry-run";
const onlyArg = process.argv.find((arg) => arg.startsWith("--only="));
const only = onlyArg ? onlyArg.slice("--only=".length) : "";
const assertAccepted = process.argv.includes("--assert-accepted");
let cachedAccessToken = "";

const messySpeechQuestion = {
  id: "regression_messy_speech",
  title: "被延迟的确认",
  scenario:
    "一个小组准备在周五提交一份活动方案。小雅负责写初稿，小明负责确认预算，小陈负责最后整合并提交。周三晚上，小雅把初稿发到了三人群里，并说“我这部分先放这里，后面你们看一下”。小明周四上午回复“预算我晚点确认”，但之后没有再发消息。小陈周五上午发现预算没有写进方案，于是临时提交了一个没有预算明细的版本。提交后，负责人认为方案不完整，需要重新修改。三个人都觉得自己不是主要责任方。",
  question:
    "如果你要判断这次方案不完整的主要原因，你会怎么推理？你认为责任主要在哪里？请说出你的推理过程和最终判断。",
  expected_reasoning: "区分直接任务责任、最终把关责任和协作闭环责任。",
  core_logic_type: ["causal_reasoning", "responsibility_attribution"],
  stages: [
    {
      id: "stage_1",
      title: "第一段",
      prompt: "请先说出你的初步判断。",
    },
  ],
};

const messySpeechTranscript = `呃，我觉得吧，这个事情，啊，第一反应肯定是小明的问题，因为预算嘛，就是他说了晚点确认，那你说了你就要给，对吧。

但是我又觉得，呃，小陈也有问题，因为他是最后提交的人，他怎么能不看呢？不过等一下，如果小陈其实之前被小明坑过很多次，或者他们平时就是小明老拖延，那小陈可能也懒得催了，啊这个虽然题目没说，但现实里很可能是这样。

然后小雅，我感觉她没啥问题，她都发群里了。可是，呃，也不一定，因为她说“你们看一下”这个话其实很模糊，她是不是也有点甩锅？就是我完成我的了，剩下你们自己看。嗯……但我还是觉得她不是主要问题。

所以主要责任是小明。因为如果小明预算给了，就不会出问题。小陈没检查只是后面的事情。啊不对，也不能说只是后面，因为他提交的是最终版本，他应该负责最终结果。可是预算不是他负责的，所以，嗯，我觉得七成小明，三成小陈，小雅最多一成吧。

总之我觉得这种事情就是有人承诺了没做到，后面的人就很难办。主要还是小明没有责任心。`;

const cakeQuestion = {
  id: "regression_audio_cake",
  title: "谁偷吃了蛋糕",
  scenario:
    "蛋糕只可能被小蓝、小青、小白中的一人偷吃。三人中恰好一人说假话。小蓝说：“不是我吃的。”小青说：“是小白吃的。”小白说：“小青说的是假话。”",
  question: "谁偷吃了蛋糕？谁说了假话？请逐步推理。",
  expected_reasoning: "枚举所有满足条件的分支，并判断是否能够唯一确定答案。",
  core_logic_type: ["truth_teller_liar", "information_sufficiency"],
  observable_dimensions: ["推理结构", "结论闭环"],
  stages: [
    {
      id: "stage_1",
      title: "第一段",
      story:
        "蛋糕只可能被小蓝、小青、小白中的一人偷吃。三人中恰好一人说假话。小蓝说：“不是我吃的。”小青说：“是小白吃的。”小白说：“小青说的是假话。”",
      question: "谁偷吃了蛋糕？谁说了假话？",
      expected_signal: "是否能识别题目存在多个可能解或信息不足。",
    },
  ],
};

const fixtures = [
  {
    id: "self_text_messy_speech",
    kind: "self_text",
    requiredFiles: [],
  },
  {
    id: "self_audio_cake",
    kind: "self_audio",
    requiredFiles: ["/Users/yun/Downloads/5月13日 13点05分.m4a"],
  },
  {
    id: "relationship_long_screenshot",
    kind: "relationship_image",
    requiredFiles: ["/Users/yun/Downloads/微信图片_20260512222439_361_211.jpg"],
  },
  {
    id: "relationship_long_screenshot_heavy",
    kind: "relationship_image",
    requiredFiles: ["/Users/yun/Downloads/微信图片_20260514124242_913_203.jpg"],
  },
  {
    id: "relationship_long_audio",
    kind: "relationship_audio",
    requiredFiles: ["/Users/yun/Downloads/2026-05-15 10-59-34 (2)_1.mp3"],
  },
];

async function main() {
  const availability = fixtures.map((fixture) => ({
    id: fixture.id,
    kind: fixture.kind,
    files: fixture.requiredFiles.map((file) => ({
      file,
      exists: fs.existsSync(file),
    })),
  }));

  console.log(JSON.stringify({ mode, availability }, null, 2));

  const missing = availability.flatMap((item) => item.files.filter((file) => !file.exists));
  if (missing.length) {
    process.exitCode = 1;
    return;
  }

  if (mode === "dry-run") {
    return;
  }

  await ensureServer();
  const accessToken = await getRegressionAccessToken();
  if (shouldRun("self_text_messy_speech")) {
    await runSelfTextRegression(accessToken);
  }
  if (shouldRun("self_audio_cake")) {
    await runSelfAudioRegression(accessToken);
  }
  if (shouldRun("relationship_long_screenshot")) {
    await runRelationshipRegression(
      "relationship_long_screenshot",
      "/Users/yun/Downloads/微信图片_20260512222439_361_211.jpg",
      accessToken,
    );
  }
  if (shouldRun("relationship_long_screenshot_heavy")) {
    await runRelationshipRegression(
      "relationship_long_screenshot_heavy",
      "/Users/yun/Downloads/微信图片_20260514124242_913_203.jpg",
      accessToken,
    );
  }
}

async function ensureServer() {
  const response = await fetch(baseUrl);
  if (!response.ok) {
    throw new Error(`Local server is unavailable: ${response.status}`);
  }
}

async function runSelfTextRegression(accessToken) {
  const response = await fetch(`${baseUrl}/api/analyze`, {
    method: "POST",
    headers: { ...authHeaders(accessToken), "Content-Type": "application/json" },
    body: JSON.stringify({
      question: messySpeechQuestion,
      raw_transcript: messySpeechTranscript,
      confirmed_transcript: messySpeechTranscript,
      self_setup: {
        purpose: "看情绪如何影响推理",
        focus: ["动机", "情绪现实", "结构现实"],
        mood: "平静",
      },
    }),
  });
  const data = await response.json();
  console.log(
    JSON.stringify(
      {
        id: "self_text_messy_speech",
        status: response.status,
        ok: response.ok,
        hasReport: Boolean(data.report_markdown),
        hasTrace: Boolean(data.process_trace?.length),
      },
      null,
      2,
    ),
  );
  await printRunCost(data.run_id);
}

async function runSelfAudioRegression(accessToken) {
  const filePath = "/Users/yun/Downloads/5月13日 13点05分.m4a";
  logProgress("self_audio_cake", "converting audio to browser-compatible wav");
  const bytes = await convertAudioToWavBytes(filePath);
  logProgress("self_audio_cake", `converted wav bytes=${bytes.length}`);
  const fileName = "self-audio-cake.wav";
  const formData = new FormData();
  formData.append("audio", new File([bytes], fileName, { type: "audio/wav" }), fileName);
  formData.append("question", JSON.stringify(cakeQuestion));
  formData.append(
    "self_setup",
    JSON.stringify({
      purpose: "发现逻辑漏洞",
      focus: ["逻辑漏洞", "结论闭环"],
      mood: "平静",
    }),
  );
  formData.append("stage_labels", JSON.stringify(["第一段"]));

  logProgress("self_audio_cake", "submitting /api/analyze-audio");
  const response = await fetch(`${baseUrl}/api/analyze-audio`, {
    method: "POST",
    headers: authHeaders(accessToken),
    body: formData,
  });
  const acceptedData = await response.json();
  if (response.status === 202) {
    logProgress("self_audio_cake", `accepted async job_id=${acceptedData.job_id || "missing"}`);
  } else {
    logProgress("self_audio_cake", `sync response status=${response.status}`);
  }
  if (assertAccepted) {
    console.log(
      JSON.stringify(
        {
          id: "self_audio_cake",
          mode: "assert-accepted",
          status: response.status,
          ok: response.ok,
          acceptedAsync: response.status === 202,
          job_id: acceptedData.job_id || null,
          hasTrace: Boolean(acceptedData.process_trace?.length),
          error: acceptedData.error || null,
        },
        null,
        2,
      ),
    );
    return;
  }
  const data =
    response.status === 202 && acceptedData.job_id
      ? await waitForSelfAudioJob(acceptedData.job_id, accessToken)
      : acceptedData;
  console.log(
    JSON.stringify(
      {
        id: "self_audio_cake",
        status: response.status,
        ok: response.ok,
        acceptedAsync: response.status === 202,
        hasReport: Boolean(data.report_markdown),
        hasTrace: Boolean(data.process_trace?.length),
        error: data.error || null,
      },
      null,
      2,
    ),
  );
  await printRunCost(data.run_id);
}

async function waitForSelfAudioJob(jobId, accessToken) {
  const startedAt = Date.now();
  let lastPrinted = "";
  while (Date.now() - startedAt < 20 * 60 * 1000) {
    const response = await fetch(`${baseUrl}/api/analyze-audio/jobs/${jobId}`, {
      headers: authHeaders(accessToken),
    });
    const data = await response.json();
    const latestTrace = data.process_trace?.at(-1);
    const line = `status=${data.status}; trace=${data.process_trace?.length || 0}; latest=${latestTrace?.userMessage || latestTrace?.debugStage || "none"}`;
    if (line !== lastPrinted) {
      logProgress("self_audio_cake", line);
      lastPrinted = line;
    }
    if (data.status === "completed") return data.result;
    if (data.status === "failed") {
      throw new Error(data.job_error?.message || "Self-audio async job failed.");
    }
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  throw new Error("Timed out waiting for self-audio async job.");
}

function logProgress(id, message) {
  console.log(`[${new Date().toISOString()}] [${id}] ${message}`);
}

async function convertAudioToWavBytes(filePath) {
  const sourceBase64 = fs.readFileSync(filePath).toString("base64");
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_EXECUTABLE_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  });
  try {
    const page = await browser.newPage();
    const wavBase64 = await page.evaluate(async (base64) => {
      const sourceBytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const audioContext = new AudioContext();
      const decoded = await audioContext.decodeAudioData(sourceBytes.buffer.slice(0));
      const monoSamples = new Float32Array(decoded.length);
      for (let channelIndex = 0; channelIndex < decoded.numberOfChannels; channelIndex += 1) {
        const channel = decoded.getChannelData(channelIndex);
        for (let sampleIndex = 0; sampleIndex < decoded.length; sampleIndex += 1) {
          monoSamples[sampleIndex] += channel[sampleIndex] / decoded.numberOfChannels;
        }
      }
      await audioContext.close();

      const targetRate = 16_000;
      const ratio = decoded.sampleRate / targetRate;
      const outputLength = Math.floor(monoSamples.length / ratio);
      const downsampled = new Float32Array(outputLength);
      for (let index = 0; index < outputLength; index += 1) {
        const start = Math.floor(index * ratio);
        const end = Math.min(Math.floor((index + 1) * ratio), monoSamples.length);
        let sum = 0;
        let count = 0;
        for (let sampleIndex = start; sampleIndex < end; sampleIndex += 1) {
          sum += monoSamples[sampleIndex];
          count += 1;
        }
        downsampled[index] = count ? sum / count : monoSamples[start] || 0;
      }

      const bytesPerSample = 2;
      const dataSize = downsampled.length * bytesPerSample;
      const buffer = new ArrayBuffer(44 + dataSize);
      const view = new DataView(buffer);
      const writeAscii = (offset, text) => {
        for (let index = 0; index < text.length; index += 1) {
          view.setUint8(offset + index, text.charCodeAt(index));
        }
      };
      writeAscii(0, "RIFF");
      view.setUint32(4, 36 + dataSize, true);
      writeAscii(8, "WAVE");
      writeAscii(12, "fmt ");
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, targetRate, true);
      view.setUint32(28, targetRate * bytesPerSample, true);
      view.setUint16(32, bytesPerSample, true);
      view.setUint16(34, 8 * bytesPerSample, true);
      writeAscii(36, "data");
      view.setUint32(40, dataSize, true);
      let offset = 44;
      for (const sample of downsampled) {
        const clamped = Math.max(-1, Math.min(1, sample));
        view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
        offset += bytesPerSample;
      }
      const bytes = new Uint8Array(buffer);
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return btoa(binary);
    }, sourceBase64);
    return Buffer.from(wavBase64, "base64");
  } finally {
    await browser.close();
  }
}

async function runRelationshipRegression(id, filePath, accessToken) {
  const bytes = fs.readFileSync(filePath);
  const fileName = path.basename(filePath);
  const formData = new FormData();
  formData.append("images", new File([bytes], fileName, { type: "image/jpeg" }), fileName);
  formData.append(
    "context",
    JSON.stringify({
      relationshipType: "朋友",
      userRole: "右侧/本人",
      focus: ["动机", "控制", "责任", "怎么回应"],
      materialMode: "screenshots",
      relationshipStage: "刚发生",
    }),
  );

  const response = await fetch(`${baseUrl}/api/analyze-relationship`, {
    method: "POST",
    headers: authHeaders(accessToken),
    body: formData,
  });
  const data = await response.json();
  console.log(
    JSON.stringify(
      {
        id,
        status: response.status,
        ok: response.ok,
        hasReport: Boolean(data.report_markdown),
        hasOcrText: Boolean(data.ocr_text),
        hasTrace: Boolean(data.process_trace?.length),
      },
      null,
      2,
    ),
  );
  await printRunCost(data.run_id);
}

function authHeaders(accessToken) {
  return {
    Authorization: `Bearer ${accessToken}`,
    "X-Shadowlogic-Session-Id": "regression-suite",
  };
}

async function getRegressionAccessToken() {
  if (cachedAccessToken) return cachedAccessToken;

  const providedToken = process.env.REGRESSION_SUPABASE_ACCESS_TOKEN?.trim();
  if (providedToken) {
    cachedAccessToken = providedToken;
    return cachedAccessToken;
  }

  const email = process.env.REGRESSION_USER_EMAIL?.trim();
  const password = process.env.REGRESSION_USER_PASSWORD;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  )?.trim();

  if (!email || !password || !supabaseUrl || !anonKey) {
    throw new Error(
      "Regression execution requires REGRESSION_SUPABASE_ACCESS_TOKEN, or REGRESSION_USER_EMAIL + REGRESSION_USER_PASSWORD with Supabase public config. This uses real auth; no local bypass is allowed.",
    );
  }

  const response = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password }),
  });
  const data = await response.json();
  if (!response.ok || !data.access_token) {
    throw new Error(`Supabase regression login failed: ${data.error_description || data.msg || response.status}`);
  }

  cachedAccessToken = data.access_token;
  return cachedAccessToken;
}

function loadLocalEnv() {
  for (const fileName of [".env.local", ".env"]) {
    const filePath = path.join(process.cwd(), fileName);
    if (!fs.existsSync(filePath)) continue;
    const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
      if (!match || process.env[match[1]] !== undefined) continue;
      process.env[match[1]] = unquoteEnvValue(match[2]);
    }
  }
}

function unquoteEnvValue(value) {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

async function printRunCost(runId) {
  if (!runId) return;
  const response = await fetch(`${baseUrl}/api/ops/runs?limit=40`);
  if (!response.ok) return;
  const payload = await response.json();
  const runs = payload.runs || [];
  const run = runs.find((item) => item.runId === runId);
  if (!run?.costEstimate) return;
  console.log(
    JSON.stringify(
      {
        run_id: runId,
        estimated_cost: run.costEstimate.totalEstimatedCost,
        model_usage: run.modelUsage,
      },
      null,
      2,
    ),
  );
}

function shouldRun(id) {
  return !only || only === id;
}

await main();
