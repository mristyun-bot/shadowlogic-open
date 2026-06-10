import { chromium } from "playwright";

const baseUrl = process.env.REGRESSION_BASE_URL || "http://localhost:3000";
const audioPath = process.env.REGRESSION_LONG_AUDIO_FILE || "/Users/yun/Downloads/2026-05-15 10-59-34 (2)_1.mp3";
const waitForReport = process.argv.includes("--wait-for-report");
const assertAccepted = process.argv.includes("--assert-accepted");
const chromeExecutablePath =
  process.env.CHROME_EXECUTABLE_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const browser = await chromium.launch({
  headless: true,
  executablePath: chromeExecutablePath,
});
const page = await browser.newPage();
const logs = [];
page.on("console", (message) => logs.push(message.text()));
await page.addInitScript(() => localStorage.setItem("luojichanpin.invite.authed", "true"));

try {
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await page.getByText("看清一段关系", { exact: true }).last().click();
  await page.getByText("继续选择材料", { exact: true }).click();
  await page.getByText("电话/语音录音", { exact: true }).click();
  await page.locator('input[type="file"]').setInputFiles(audioPath);
  await page.getByText("进入材料核对", { exact: true }).click();

  const responsePromise = waitForReport || assertAccepted
    ? page.waitForResponse(
        (response) => response.url().includes("/api/analyze-relationship") && response.request().method() === "POST",
        { timeout: 30 * 60 * 1000 },
      )
    : null;

  await page.getByText("确认材料并开始分析", { exact: true }).click();
  await page.waitForFunction(
    () => document.body.innerText.includes("正在为长录音分段"),
    { timeout: 60 * 1000 },
  );
  await page.waitForFunction(
    () =>
      Array.from(document.querySelectorAll("body")).some((node) =>
        node.textContent?.includes("正在分析关系材料"),
      ),
    { timeout: 5 * 60 * 1000 },
  );
  await waitForLog(logs, "[relationship-audio] prepared chunks", 5 * 60 * 1000);
  await waitForLog(logs, "[relationship-audio] submitting chunked audio", 5 * 60 * 1000);

  const preparedChunkLog = logs.find((line) => line.includes("[relationship-audio] prepared chunks"));
  const submittingChunkLog = logs.find((line) => line.includes("[relationship-audio] submitting chunked audio"));

  if (!preparedChunkLog || !submittingChunkLog) {
    throw new Error("Browser flow did not confirm chunk preparation and submission.");
  }

  if (!waitForReport && !assertAccepted) {
    console.log(
      JSON.stringify(
        {
          mode: "chunking-only",
          ok: true,
          preparedChunkLog,
          submittingChunkLog,
        },
        null,
        2,
      ),
    );
    process.exit(0);
  }

  const response = await responsePromise;
  if (assertAccepted && !waitForReport) {
    await page.waitForFunction(
      () => document.body.innerText.includes("长录音正在后台分析"),
      { timeout: 60 * 1000 },
    );
    const data = await safeJson(response);
    console.log(
      JSON.stringify(
        {
          mode: "async-accepted",
          status: response.status(),
          ok: response.ok(),
          accepted: Boolean(data?.accepted),
          job_id: data?.job_id,
          run_id: data?.run_id,
          uiAccepted: true,
        },
        null,
        2,
      ),
    );
    process.exit(response.status() === 202 ? 0 : 1);
  }
  const data = await response.json();
  let finalData = data;
  if (response.status() === 202 && data.job_id) {
    finalData = await waitForRelationshipJob(data.job_id);
  }
  console.log(
    JSON.stringify(
      {
        mode: "full-report",
        status: response.status(),
        ok: response.ok(),
        run_id: finalData.run_id,
        acceptedAsync: response.status() === 202,
        hasReport: Boolean(finalData.report_markdown),
        longAudioSegmentCount: finalData.long_audio_segment_results?.length || 0,
        hasIntegration: Boolean(finalData.long_audio_integration_result),
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}

async function safeJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function waitForLog(logs, fragment, timeoutMs) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (logs.some((line) => line.includes(fragment))) return;
    await page.waitForTimeout(500);
  }
  throw new Error(`Timed out waiting for browser log: ${fragment}`);
}

async function waitForRelationshipJob(jobId) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < 30 * 60 * 1000) {
    const response = await page.request.get(`${baseUrl}/api/analyze-relationship/jobs/${jobId}`);
    const data = await response.json();
    if (data.status === "completed") return data.result;
    if (data.status === "failed") {
      throw new Error(data.job_error?.message || "Long-audio async job failed.");
    }
    await page.waitForTimeout(3000);
  }
  throw new Error("Timed out waiting for long-audio async job.");
}
