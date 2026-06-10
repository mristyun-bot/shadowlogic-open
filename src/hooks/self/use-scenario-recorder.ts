"use client";

import {
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { Step } from "@/lib/types";
import {
  assertUsablePcmAudio,
  decodeAudioFileToWavBlob,
  encodeWavBlob,
} from "@/services/browser-material-service";
import type { ApiState } from "@/types/app-ui";

type UseScenarioRecorderOptions = {
  initialApiState: ApiState;
  setApiState: Dispatch<SetStateAction<ApiState>>;
  setStep: (step: Step) => void;
};

export function useScenarioRecorder({
  initialApiState,
  setApiState,
  setStep,
}: UseScenarioRecorderOptions) {
  const [currentStageAudioBlob, setCurrentStageAudioBlob] =
    useState<Blob | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);

  const audioContextRef = useRef<AudioContext | null>(null);
  const audioProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const audioSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioSampleRateRef = useRef(44_100);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const timerRef = useRef<number | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  function clearRecordingTimer() {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }

  function startRecordingTimer() {
    clearRecordingTimer();
    timerRef.current = window.setInterval(() => {
      setRecordingSeconds((seconds) => seconds + 1);
    }, 1000);
  }

  async function cleanupActiveRecorder() {
    audioProcessorRef.current?.disconnect();
    audioSourceRef.current?.disconnect();
    audioStreamRef.current?.getTracks().forEach((track) => track.stop());
    await audioContextRef.current?.close();

    audioProcessorRef.current = null;
    audioSourceRef.current = null;
    audioStreamRef.current = null;
    audioContextRef.current = null;
    clearRecordingTimer();
  }

  async function startRecording() {
    setApiState(initialApiState);
    setRecordingSeconds(0);
    pcmChunksRef.current = [];
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const AudioContextClass =
        window.AudioContext || window.webkitAudioContext;
      const audioContext = new AudioContextClass();
      const source = audioContext.createMediaStreamSource(stream);
      const processor = audioContext.createScriptProcessor(4096, 1, 1);

      processor.onaudioprocess = (event) => {
        const input = event.inputBuffer.getChannelData(0);
        pcmChunksRef.current.push(new Float32Array(input));
      };

      source.connect(processor);
      processor.connect(audioContext.destination);

      audioStreamRef.current = stream;
      audioContextRef.current = audioContext;
      audioSourceRef.current = source;
      audioProcessorRef.current = processor;
      audioSampleRateRef.current = audioContext.sampleRate;
      setIsRecording(true);
      setIsPaused(false);
      startRecordingTimer();
    } catch (error) {
      setApiState({
        ...initialApiState,
        error: getMicrophoneStartupError(error),
      });
    }
  }

  async function pauseRecording() {
    if (!isRecording || isPaused) return;
    await audioContextRef.current?.suspend();
    clearRecordingTimer();
    setIsPaused(true);
  }

  async function resumeRecording() {
    if (!isRecording || !isPaused) return;
    await audioContextRef.current?.resume();
    startRecordingTimer();
    setIsPaused(false);
  }

  function stopRecording() {
    if (!isRecording) return;
    setApiState({ ...initialApiState, loading: true });
    void stopWavRecording();
  }

  async function stopWavRecording() {
    await cleanupActiveRecorder();
    setIsRecording(false);
    setIsPaused(false);
    transcribeScenarioRecording();
  }

  async function redoRecording() {
    if (isRecording) {
      await cleanupActiveRecorder();
    }

    pcmChunksRef.current = [];
    setRecordingSeconds(0);
    setIsRecording(false);
    setIsPaused(false);
    setCurrentStageAudioBlob(null);
    setApiState(initialApiState);
  }

  function transcribeScenarioRecording() {
    try {
      assertUsablePcmAudio(pcmChunksRef.current, audioSampleRateRef.current);
      const audioBlob = encodeWavBlob(
        pcmChunksRef.current,
        audioSampleRateRef.current,
      );
      setCurrentStageAudioBlob(audioBlob);
      setApiState(initialApiState);
      setStep("scenario");
    } catch (error) {
      pcmChunksRef.current = [];
      setCurrentStageAudioBlob(null);
      setRecordingSeconds(0);
      setApiState({
        ...initialApiState,
        error: error instanceof Error ? error.message : "没有录到清晰声音，请重新录一次。",
      });
    }
  }

  async function analyzeUploadedAudio(file: File) {
    setApiState({ ...initialApiState, loading: true });
    try {
      const wavBlob = await decodeAudioFileToWavBlob(file);
      setCurrentStageAudioBlob(wavBlob);
      setApiState(initialApiState);
    } catch (error) {
      setApiState({
        ...initialApiState,
        error:
          error instanceof Error
            ? getUploadedAudioError(error)
            : "上传录音解码失败，请换成 mp3、wav 或重新导出音频",
      });
    } finally {
      if (uploadInputRef.current) {
        uploadInputRef.current.value = "";
      }
    }
  }

  function clearCurrentStageAudio() {
    pcmChunksRef.current = [];
    setCurrentStageAudioBlob(null);
    setRecordingSeconds(0);
  }

  function resetRecorder() {
    if (isRecording) {
      void cleanupActiveRecorder();
    }
    clearCurrentStageAudio();
    setIsRecording(false);
    setIsPaused(false);
  }

  return {
    currentStageAudioBlob,
    isRecording,
    isPaused,
    recordingSeconds,
    uploadInputRef,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    redoRecording,
    analyzeUploadedAudio,
    clearCurrentStageAudio,
    resetRecorder,
  };
}

function getMicrophoneStartupError(error: unknown) {
  if (error instanceof DOMException && ["NotAllowedError", "SecurityError"].includes(error.name)) {
    return "无法启动麦克风：请在浏览器里允许麦克风权限后再录音。";
  }
  if (error instanceof DOMException && ["NotFoundError", "DevicesNotFoundError"].includes(error.name)) {
    return "没有检测到可用麦克风，请换一个设备或检查系统录音设置。";
  }
  return error instanceof Error ? `无法启动麦克风：${error.message}` : "无法启动麦克风";
}

function getUploadedAudioError(error: Error) {
  if (error.message.includes("录音太短") || error.message.includes("没有录到清晰声音")) {
    return error.message;
  }
  return `上传录音解码失败：${error.message}`;
}
