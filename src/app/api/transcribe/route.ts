import { NextResponse } from "next/server";
import { aiProviderName, hasTranscriptionConfig, transcribeAudio } from "@/lib/aihubmix";
import { authErrorResponse, maxAudioBytes, requireApiUser, validateFiles } from "@/lib/api/security";

export async function POST(request: Request) {
  const auth = await requireApiUser(request);
  if ("error" in auth) {
    return authErrorResponse(auth);
  }

  if (!hasTranscriptionConfig()) {
    return NextResponse.json(
      {
        error:
          "未配置真实语音转写模型。已禁止使用 mock 转写，避免生成和你输入不一致的报告。",
      },
      { status: 503 },
    );
  }

  try {
    const formData = await request.formData();
    const audio = formData.get("audio");

    if (!(audio instanceof File)) {
      return NextResponse.json({ error: "Missing audio file" }, { status: 400 });
    }
    validateFiles([audio], {
      label: "语音",
      maxCount: 1,
      maxBytes: maxAudioBytes,
      allowedTypePrefix: "audio/",
    });

    const rawTranscript = await transcribeAudio(audio);
    return NextResponse.json({
      raw_transcript: rawTranscript,
      language: "zh",
      provider: aiProviderName.toLowerCase(),
      transcription_version: "openai_compatible_transcription_v0.2",
      mock: false,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Failed to transcribe audio",
      },
      { status: 500 },
    );
  }
}
