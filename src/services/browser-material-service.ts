"use client";

declare global {
  interface Window {
    webkitAudioContext?: typeof AudioContext;
  }
}

const targetWavSampleRate = 16_000;
const minimumAudioSeconds = 1;
const minimumPeakAmplitude = 0.015;
const minimumRmsAmplitude = 0.0025;
const minimumActiveSampleRatio = 0.002;
const activeSampleThreshold = 0.01;
const relationshipImageTargetWidth = 900;
const relationshipImageFallbackTargetWidth = 760;
const relationshipImageSegmentTargetHeight = 5200;
const relationshipImageFallbackSegmentTargetHeight = 4600;
const relationshipImageJpegQuality = 0.72;
const relationshipImageFallbackJpegQuality = 0.62;
const relationshipUploadSafeBytes = 2.8 * 1024 * 1024;

export type MaterialManifest = {
  version: "relationship_material_manifest_v1";
  generatedAt: string;
  sources: Array<{
    sourceId: string;
    kind: "image" | "audio";
    name: string;
    originalSize: number;
    width?: number;
    height?: number;
    segments: Array<{
      segmentId: string;
      order: number;
      fileName: string;
      size: number;
      sourceY?: number;
      sourceHeight?: number;
      width?: number;
      height?: number;
      durationSeconds?: number;
      overlapSeconds?: number;
    }>;
  }>;
};

export type PreparedRelationshipImages = {
  files: File[];
  manifestSources: MaterialManifest["sources"];
  totalBytes: number;
};

export function encodeWavBlob(chunks: Float32Array[], sampleRate: number) {
  const samples = downsamplePcm(mergePcmChunks(chunks), sampleRate, targetWavSampleRate);
  const bytesPerSample = 2;
  const dataSize = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetWavSampleRate, true);
  view.setUint32(28, targetWavSampleRate * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, 8 * bytesPerSample, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (const sample of samples) {
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += bytesPerSample;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

export async function decodeAudioFileToWavBlob(file: File) {
  const { audioContext, monoSamples, sampleRate } = await decodeAudioFile(file);
  try {
    assertUsablePcmAudio([monoSamples], sampleRate);
    return encodeWavBlob([monoSamples], sampleRate);
  } finally {
    await audioContext.close();
  }
}

export function assertUsablePcmAudio(chunks: Float32Array[], sampleRate: number) {
  const summary = inspectPcmAudio(chunks, sampleRate);
  if (summary.durationSeconds < minimumAudioSeconds) {
    throw new Error("录音太短了，请至少说完整一句话后再提交。");
  }
  if (
    summary.peakAmplitude < minimumPeakAmplitude ||
    summary.rmsAmplitude < minimumRmsAmplitude ||
    summary.activeSampleRatio < minimumActiveSampleRatio
  ) {
    throw new Error("没有录到清晰声音，请确认麦克风权限已开启，并靠近麦克风重新录一次。");
  }
}

export async function decodeAudioFileToWavChunks(file: File, chunkSeconds = 90, overlapSeconds = 15) {
  const { audioContext, monoSamples, sampleRate } = await decodeAudioFile(file);

  try {
    const chunkLength = Math.max(1, Math.floor(chunkSeconds * sampleRate));
    const overlapLength = Math.max(0, Math.floor(overlapSeconds * sampleRate));
    const stride = Math.max(1, chunkLength - overlapLength);
    const chunks: Blob[] = [];

    for (let start = 0; start < monoSamples.length; start += stride) {
      const end = Math.min(start + chunkLength, monoSamples.length);
      chunks.push(encodeWavBlob([monoSamples.slice(start, end)], sampleRate));
      await yieldToBrowser();
      if (end === monoSamples.length) break;
    }

    console.info(
      "[relationship-audio] prepared chunks",
      JSON.stringify({
        source_name: file.name,
        source_size: file.size,
        chunk_seconds: chunkSeconds,
        overlap_seconds: overlapSeconds,
        chunk_count: chunks.length,
        chunk_sizes: chunks.map((chunk) => chunk.size),
      }),
    );

    return chunks;
  } finally {
    await audioContext.close();
  }
}

export function formatFileSize(size: number) {
  if (size < 1024 * 1024) {
    return `${Math.max(1, Math.round(size / 1024))} KB`;
  }
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

export async function prepareRelationshipImagesForUpload(files: File[]) {
  return prepareRelationshipImageMaterial(files).then((prepared) => prepared.files);
}

export async function prepareRelationshipImageMaterial(files: File[]): Promise<PreparedRelationshipImages> {
  let prepared = await buildRelationshipImageMaterial(files, {
    targetWidth: relationshipImageTargetWidth,
    segmentTargetHeight: relationshipImageSegmentTargetHeight,
    quality: relationshipImageJpegQuality,
  });

  if (prepared.totalBytes > relationshipUploadSafeBytes) {
    prepared = await buildRelationshipImageMaterial(files, {
      targetWidth: relationshipImageFallbackTargetWidth,
      segmentTargetHeight: relationshipImageFallbackSegmentTargetHeight,
      quality: relationshipImageFallbackJpegQuality,
    });
  }

  return prepared;
}

function makeSourceId(prefix: string, index: number) {
  return `${prefix}_${String(index + 1).padStart(3, "0")}`;
}

async function buildRelationshipImageMaterial(
  files: File[],
  options: {
    targetWidth: number;
    segmentTargetHeight: number;
    quality: number;
  },
) {
  const prepared: File[] = [];
  const manifestSources: MaterialManifest["sources"] = [];

  for (const [fileIndex, file] of files.entries()) {
    const sourceId = makeSourceId("img", fileIndex);
    const preparedSource = await compressRelationshipImage(file, sourceId, options);
    prepared.push(...preparedSource.files);
    manifestSources.push(preparedSource.manifestSource);
    await yieldToBrowser();
  }

  return {
    files: prepared,
    manifestSources,
    totalBytes: prepared.reduce((sum, file) => sum + file.size, 0),
  };
}

async function compressRelationshipImage(
  file: File,
  sourceId: string,
  options: {
    targetWidth: number;
    segmentTargetHeight: number;
    quality: number;
  },
) {
  const image = await loadBrowserImage(file);
  const scale = Math.min(1, options.targetWidth / image.width);
  const outputWidth = Math.max(1, Math.round(image.width * scale));
  const sourceSegmentHeight = Math.max(
    1,
    Math.floor(options.segmentTargetHeight / scale),
  );
  const segmentCount = Math.max(1, Math.ceil(image.height / sourceSegmentHeight));
  const result: File[] = [];
  const manifestSegments: MaterialManifest["sources"][number]["segments"] = [];
  const baseName = stripFileExtension(file.name) || "relationship-image";
  const sourceWidth = image.width;
  const sourceHeight = image.height;

  try {
    for (let index = 0; index < segmentCount; index += 1) {
      const sourceY = index * sourceSegmentHeight;
      const sourceHeight = Math.min(sourceSegmentHeight, image.height - sourceY);
      const outputHeight = Math.max(1, Math.round(sourceHeight * scale));
      const fileName =
        segmentCount > 1
          ? `${baseName}-part-${String(index + 1).padStart(2, "0")}.jpg`
          : `${baseName}.jpg`;
      const blob = await renderImageSegmentToJpeg({
        image,
        sourceY,
        sourceHeight,
        outputWidth,
        outputHeight,
        quality: options.quality,
      });
      result.push(new File([blob], fileName, { type: "image/jpeg", lastModified: file.lastModified || Date.now() }));
      manifestSegments.push({
        segmentId: `${sourceId}_part_${String(index + 1).padStart(2, "0")}`,
        order: index + 1,
        fileName,
        size: blob.size,
        sourceY,
        sourceHeight,
        width: outputWidth,
        height: outputHeight,
      });
      await yieldToBrowser();
    }
  } finally {
    if ("close" in image && typeof image.close === "function") {
      image.close();
    }
  }

  console.info(
    "[relationship-image] prepared upload images",
    JSON.stringify({
      source_name: file.name,
      source_size: file.size,
      source_width: sourceWidth,
      source_height: sourceHeight,
      segment_count: result.length,
      output_sizes: result.map((item) => item.size),
    }),
  );

  return {
    files: result,
    manifestSource: {
      sourceId,
      kind: "image" as const,
      name: file.name,
      originalSize: file.size,
      width: sourceWidth,
      height: sourceHeight,
      segments: manifestSegments,
    },
  };
}

async function renderImageSegmentToJpeg({
  image,
  sourceY,
  sourceHeight,
  outputWidth,
  outputHeight,
  quality,
}: {
  image: ImageBitmap | HTMLImageElement;
  sourceY: number;
  sourceHeight: number;
  outputWidth: number;
  outputHeight: number;
  quality: number;
}) {
  const canvas = document.createElement("canvas");
  canvas.width = outputWidth;
  canvas.height = outputHeight;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("浏览器无法处理这张截图，请换一张更清晰的截图。");
  }
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(
    image,
    0,
    sourceY,
    image.width,
    sourceHeight,
    0,
    0,
    outputWidth,
    outputHeight,
  );
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("截图压缩失败，请重新选择图片。"));
          return;
        }
        resolve(blob);
      },
      "image/jpeg",
      quality,
    );
  });
}

async function loadBrowserImage(file: File) {
  if (typeof createImageBitmap === "function") {
    return createImageBitmap(file, { imageOrientation: "from-image" });
  }

  const url = URL.createObjectURL(file);
  try {
    const element = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("截图读取失败，请重新选择图片。"));
      image.src = url;
    });
    return element;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function stripFileExtension(fileName: string) {
  return fileName.replace(/\.[^.]+$/, "");
}

async function decodeAudioFile(file: File) {
  const arrayBuffer = await file.arrayBuffer();
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  const audioContext = new AudioContextClass();
  const decoded = await audioContext.decodeAudioData(arrayBuffer.slice(0));
  const monoSamples = new Float32Array(decoded.length);

  for (let channelIndex = 0; channelIndex < decoded.numberOfChannels; channelIndex += 1) {
    const channel = decoded.getChannelData(channelIndex);
    for (let sampleIndex = 0; sampleIndex < decoded.length; sampleIndex += 1) {
      monoSamples[sampleIndex] += channel[sampleIndex] / decoded.numberOfChannels;
    }
  }

  return {
    audioContext,
    monoSamples,
    sampleRate: decoded.sampleRate,
  };
}

function downsamplePcm(samples: Float32Array, sourceRate: number, targetRate: number) {
  if (sourceRate <= targetRate) {
    return samples;
  }

  const ratio = sourceRate / targetRate;
  const length = Math.floor(samples.length / ratio);
  const result = new Float32Array(length);

  for (let index = 0; index < length; index += 1) {
    const start = Math.floor(index * ratio);
    const end = Math.min(Math.floor((index + 1) * ratio), samples.length);
    let sum = 0;
    let count = 0;
    for (let sampleIndex = start; sampleIndex < end; sampleIndex += 1) {
      sum += samples[sampleIndex];
      count += 1;
    }
    result[index] = count ? sum / count : samples[start] || 0;
  }

  return result;
}

function mergePcmChunks(chunks: Float32Array[]) {
  const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const samples = new Float32Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    samples.set(chunk, offset);
    offset += chunk.length;
  }
  return samples;
}

function inspectPcmAudio(chunks: Float32Array[], sampleRate: number) {
  const samples = mergePcmChunks(chunks);
  if (!samples.length || sampleRate <= 0) {
    return {
      durationSeconds: 0,
      peakAmplitude: 0,
      rmsAmplitude: 0,
      activeSampleRatio: 0,
    };
  }

  let peakAmplitude = 0;
  let sumSquares = 0;
  let activeSamples = 0;
  for (const sample of samples) {
    const amplitude = Math.abs(sample);
    if (amplitude > peakAmplitude) peakAmplitude = amplitude;
    sumSquares += sample * sample;
    if (amplitude >= activeSampleThreshold) activeSamples += 1;
  }

  return {
    durationSeconds: samples.length / sampleRate,
    peakAmplitude,
    rmsAmplitude: Math.sqrt(sumSquares / samples.length),
    activeSampleRatio: activeSamples / samples.length,
  };
}

function writeAscii(view: DataView, offset: number, value: string) {
  for (let index = 0; index < value.length; index += 1) {
    view.setUint8(offset + index, value.charCodeAt(index));
  }
}

function yieldToBrowser() {
  return new Promise<void>((resolve) => {
    if (typeof window === "undefined") {
      resolve();
      return;
    }
    window.setTimeout(resolve, 0);
  });
}
