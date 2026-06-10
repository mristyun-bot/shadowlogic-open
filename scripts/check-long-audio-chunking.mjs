const targetWavSampleRate = 16_000;
const bytesPerSample = 2;
const wavHeaderBytes = 44;
const maxSafeRequestBytes = 4_000_000;

function estimateChunkBytes(chunkSeconds) {
  return wavHeaderBytes + chunkSeconds * targetWavSampleRate * bytesPerSample;
}

function estimateChunkCount(totalSeconds, chunkSeconds, overlapSeconds) {
  const stride = chunkSeconds - overlapSeconds;
  if (totalSeconds <= chunkSeconds) return 1;
  return Math.ceil((totalSeconds - chunkSeconds) / stride) + 1;
}

const totalSeconds = Number(process.argv[2] || 24 * 60);
const chunkSeconds = Number(process.argv[3] || 90);
const overlapSeconds = Number(process.argv[4] || 15);
const estimatedBytes = estimateChunkBytes(chunkSeconds);
const estimatedChunks = estimateChunkCount(totalSeconds, chunkSeconds, overlapSeconds);

console.log(
  JSON.stringify(
    {
      total_seconds: totalSeconds,
      chunk_seconds: chunkSeconds,
      overlap_seconds: overlapSeconds,
      estimated_chunk_count: estimatedChunks,
      estimated_chunk_bytes: estimatedBytes,
      max_safe_request_bytes: maxSafeRequestBytes,
      passes_safe_request_check: estimatedBytes < maxSafeRequestBytes,
    },
    null,
    2,
  ),
);

if (estimatedBytes >= maxSafeRequestBytes) {
  process.exitCode = 1;
}
