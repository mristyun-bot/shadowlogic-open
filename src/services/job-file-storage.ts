import { mkdir, readFile, rm, writeFile } from "fs/promises";
import path from "path";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

const bucketName = "shadowlogic-job-files";
let bucketReady = false;

export async function writeJobFile({
  kind,
  jobId,
  fileName,
  bytes,
  localBaseDir,
}: {
  kind: "self-analysis" | "relationship-analysis";
  jobId: string;
  fileName: string;
  bytes: ArrayBuffer;
  localBaseDir: string;
}) {
  const admin = getSupabaseAdmin();
  const safeName = storageSafeFileName(fileName);
  if (admin) {
    await ensureBucket();
    const objectPath = `${kind}/${jobId}/input/${safeName}`;
    const { error } = await admin.storage.from(bucketName).upload(objectPath, Buffer.from(bytes), {
      upsert: true,
      contentType: contentTypeFromName(safeName),
    });
    if (!error) return `supabase://${bucketName}/${objectPath}`;
    console.error("[job-file-storage] Supabase upload failed", error);
    if (process.env.VERCEL) {
      throw new Error(`Failed to persist job file: ${error.message}`);
    }
  }

  const dir = path.join(localBaseDir, jobId, "input");
  await mkdir(dir, { recursive: true });
  const target = path.join(dir, safeName);
  await writeFile(target, Buffer.from(bytes));
  return target;
}

export async function readJobFile(filePath: string) {
  if (!filePath.startsWith("supabase://")) {
    return readFile(filePath);
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    throw new Error("Supabase server credentials are required to read stored job files");
  }
  const { bucket, objectPath } = parseSupabasePath(filePath);
  const { data, error } = await admin.storage.from(bucket).download(objectPath);
  if (error) {
    throw new Error(`Failed to read stored job file: ${error.message}`);
  }
  return Buffer.from(await data.arrayBuffer());
}

export async function deleteJobFiles(filePaths: string[]) {
  const uniquePaths = Array.from(new Set(filePaths.filter(Boolean)));
  const result = {
    requested: uniquePaths.length,
    deleted: 0,
    failures: [] as Array<{ path: string; error: string }>,
  };
  const supabaseByBucket = new Map<string, string[]>();

  for (const filePath of uniquePaths) {
    if (filePath.startsWith("supabase://")) {
      try {
        const { bucket, objectPath } = parseSupabasePath(filePath);
        supabaseByBucket.set(bucket, [...(supabaseByBucket.get(bucket) || []), objectPath]);
      } catch (error) {
        result.failures.push({ path: filePath, error: error instanceof Error ? error.message : "Invalid Supabase path" });
      }
      continue;
    }

    try {
      await rm(filePath, { force: true });
      result.deleted += 1;
    } catch (error) {
      result.failures.push({ path: filePath, error: error instanceof Error ? error.message : "Local file delete failed" });
    }
  }

  const admin = getSupabaseAdmin();
  for (const [bucket, objectPaths] of supabaseByBucket.entries()) {
    if (!admin) {
      objectPaths.forEach((objectPath) =>
        result.failures.push({ path: `supabase://${bucket}/${objectPath}`, error: "Supabase admin missing" }),
      );
      continue;
    }

    const { error } = await admin.storage.from(bucket).remove(objectPaths);
    if (error) {
      objectPaths.forEach((objectPath) =>
        result.failures.push({ path: `supabase://${bucket}/${objectPath}`, error: error.message }),
      );
      continue;
    }
    result.deleted += objectPaths.length;
  }

  return result;
}

async function ensureBucket() {
  if (bucketReady) return;
  const admin = getSupabaseAdmin();
  if (!admin) throw new Error("Supabase server credentials are required to persist job files");
  const { error } = await admin.storage.createBucket(bucketName, {
    public: false,
    fileSizeLimit: "25MB",
  });
  if (error && !/already exists/i.test(error.message)) {
    throw new Error(`Failed to ensure job file bucket: ${error.message}`);
  }
  bucketReady = true;
}

function parseSupabasePath(filePath: string) {
  const value = filePath.slice("supabase://".length);
  const slash = value.indexOf("/");
  if (slash < 1) throw new Error("Invalid stored job file path");
  return {
    bucket: value.slice(0, slash),
    objectPath: value.slice(slash + 1),
  };
}

function contentTypeFromName(fileName: string) {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".mp3")) return "audio/mpeg";
  if (lower.endsWith(".m4a") || lower.endsWith(".mp4")) return "audio/mp4";
  if (lower.endsWith(".ogg")) return "audio/ogg";
  if (lower.endsWith(".flac")) return "audio/flac";
  return "audio/wav";
}

function storageSafeFileName(fileName: string) {
  const baseName = path.basename(fileName);
  const extension = path.extname(baseName).toLowerCase().replace(/[^a-z0-9.]/g, "");
  const stem = path
    .basename(baseName, path.extname(baseName))
    .normalize("NFKD")
    .replace(/[^\w.-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 96);
  return `${stem || "upload"}${extension || ""}`;
}
