type FileLike = {
  name: string;
  lastModified?: number;
};

const naturalFileNameCollator = new Intl.Collator("zh-CN", {
  numeric: true,
  sensitivity: "base",
});

export function sortFilesForAnalysis<T extends FileLike>(files: T[]) {
  return [...files].sort(compareFilesForAnalysis);
}

function compareFilesForAnalysis(a: FileLike, b: FileLike) {
  const aTimestamp = extractFileTimestamp(a.name);
  const bTimestamp = extractFileTimestamp(b.name);
  if (aTimestamp !== bTimestamp) return aTimestamp - bTimestamp;

  const aModified = a.lastModified || 0;
  const bModified = b.lastModified || 0;
  if (aModified && bModified && aModified !== bModified) return aModified - bModified;

  return naturalFileNameCollator.compare(a.name, b.name);
}

function extractFileTimestamp(fileName: string) {
  const compact = fileName.match(/(?:19|20)\d{12,}/)?.[0];
  if (compact) return Number(compact.slice(0, 14));

  const separated = fileName.match(/((?:19|20)\d{2})[-_.年]?(\d{1,2})[-_.月]?(\d{1,2})[-_\s日]?(\d{1,2})?[-_.时]?(\d{1,2})?[-_.分]?(\d{1,2})?/);
  if (!separated) return Number.MAX_SAFE_INTEGER;

  const [, year, month, day, hour = "0", minute = "0", second = "0"] = separated;
  return Number(
    `${year}${month.padStart(2, "0")}${day.padStart(2, "0")}${hour.padStart(2, "0")}${minute.padStart(2, "0")}${second.padStart(2, "0")}`,
  );
}
