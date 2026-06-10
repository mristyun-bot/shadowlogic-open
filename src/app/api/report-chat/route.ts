import { NextResponse } from "next/server";
import { chatCompletion, getAiProviderMissingConfigMessage, hasApiKey, readProjectDoc, swarmModel } from "@/lib/aihubmix";
import {
  authErrorResponse,
  assertMaxText,
  isUuid,
  maxReportChatMessageChars,
  requireApiUser,
} from "@/lib/api/security";

const reportChatbotSpecFallback = `你是 Shadow Logic / 隐线 的报告解释助手。

你的任务：
- 只解释用户已经拿到的当前报告，不重新生成完整报告。
- 回答要围绕报告中的核心判断、证据、证据校验和已发生事件复盘。
- 用户上传材料通常说明事情已经发生；你只能基于已发生材料做复盘、证据校验、立场还原、责任边界和下次同类事件准备。
- 如果用户问某个结论为什么成立，要指出报告里对应的材料依据和把握程度；只有当某个反向证据会改变核心判断时，才主动说明。
- 如果材料不足，要明确说材料缺少什么，不要补写事实。
- 不要预测对方接下来一定会怎样，不要把回答写成过程中的即时应对，除非用户明确要求为下一次同类事件准备表达。
- 不做医学诊断、法律判断、事实裁定或危机干预；这条声明不得阻止你围绕报告里的证据解释性格倾向、互动风格和动机结构。
- 不使用攻击性、诊断化或污名化标签。
- 输出给普通用户看得懂的话，不暴露后台实现。`;

const bannedTerms = [
  "圣母",
  "巨婴",
  "圣婴",
  "婴圣",
  "人格障碍",
  "病态",
  "反社会",
  "抑郁症",
  "焦虑症",
  "强迫症",
  "OCR",
  "prompt",
  "JSON",
  "接口",
];

export async function POST(request: Request) {
  const auth = await requireApiUser(request);
  if ("error" in auth) {
    return authErrorResponse(auth);
  }

  if (!hasApiKey()) {
    return NextResponse.json(
      { error: getAiProviderMissingConfigMessage("Chatbot") },
      { status: 503 },
    );
  }

  try {
    const body = (await request.json()) as {
      message?: string;
      report_id?: string | null;
      report_markdown?: string;
      analysis_entry?: "self_logic" | "relationship_material";
      question?: unknown;
      transcript?: string;
      relationship_context?: unknown;
      agent_results?: unknown;
      counter_result?: unknown;
    };

    const userMessage = body.message?.trim() || "";
    if (!userMessage) {
      return NextResponse.json({ error: "Missing message" }, { status: 400 });
    }
    assertMaxText(userMessage, maxReportChatMessageChars, "追问内容");
    if (!isUuid(body.report_id)) {
      return NextResponse.json({ error: "Missing report_id" }, { status: 400 });
    }

    const { data: report, error: reportError } = await auth.admin
      .from("analysis_reports")
      .select("id,entry,report_markdown,analysis_context,input")
      .eq("id", body.report_id)
      .eq("user_id", auth.user.id)
      .maybeSingle();

    if (reportError) {
      return NextResponse.json({ error: "报告读取失败" }, { status: 500 });
    }
    if (!report) {
      return NextResponse.json({ error: "Report not found" }, { status: 404 });
    }

    const spec = await readReportChatbotSpec();
    const reply = await chatCompletion(
      [
        {
          role: "system",
          content: `${spec}

额外要求：
- 用户可见回复中不要提及后台实现、模型名称、OCR、prompt、JSON、接口或 Agent 调度。
- 如果需要说明材料限制，请说“截图文字可能识别不完整”“录音可能听不清”“材料缺少前后文”等用户可理解的话。
- 你只能解释当前报告，不要重新生成一份完整报告。
- 用户上传材料通常说明事情已经发生；回答只能围绕已发生材料复盘、证据校验、立场还原、责任边界和下次同类事件准备。
- 不要预测对方接下来一定会怎样，不要把回答写成过程中的即时应对，除非用户明确要求为下一次同类事件准备表达。`,
        },
        {
          role: "user",
          content: JSON.stringify(
            {
              user_question: userMessage,
              analysis_entry: report.entry || body.analysis_entry || "self_logic",
              report_markdown: report.report_markdown,
              report_input: report.input || null,
              analysis_context: report.analysis_context || null,
              question: body.question || null,
              transcript: body.transcript || "",
              relationship_context: body.relationship_context || null,
              agent_results: body.agent_results || null,
              counter_result: body.counter_result || null,
            },
            null,
            2,
          ),
        },
      ],
      swarmModel,
    );

    const matchedTerm = bannedTerms.find((term) => reply.includes(term));
    if (matchedTerm) {
      return NextResponse.json(
        { error: `Chatbot reply contained banned term: ${matchedTerm}` },
        { status: 502 },
      );
    }

    return NextResponse.json({
      reply_markdown: reply,
      model: swarmModel,
      mock: false,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to chat about report";
    console.error("[report-chat]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

async function readReportChatbotSpec() {
  try {
    return await readProjectDoc("report-chatbot-spec.md");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return reportChatbotSpecFallback;
    }
    throw error;
  }
}
