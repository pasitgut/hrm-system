import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import type { FeedbackImageMimeType } from "./feedback-image-config";

function uploadRoot() {
  return resolve(process.env.MEETING_UPLOAD_DIR?.trim() || join(process.cwd(), "uploads"));
}

const extensionByMime: Record<FeedbackImageMimeType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

export function feedbackImageStoragePath(
  feedbackId: string,
  imageId: string,
  mimeType: FeedbackImageMimeType,
) {
  return `feedback/${feedbackId}/${imageId}.${extensionByMime[mimeType]}`;
}

export function resolveFeedbackImagePath(storagePath: string) {
  if (
    !/^feedback\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp|gif|avif)$/i.test(
      storagePath,
    )
  )
    throw new Error("Invalid feedback image path");

  const root = uploadRoot();
  const absolutePath = resolve(root, storagePath);
  if (!absolutePath.startsWith(`${root}${sep}`))
    throw new Error("Feedback image path is outside the uploads directory");
  return absolutePath;
}

export async function writeFeedbackImageFile(
  storagePath: string,
  data: Uint8Array,
) {
  const absolutePath = resolveFeedbackImagePath(storagePath);
  const temporaryPath = `${absolutePath}.${randomUUID()}.tmp`;
  await mkdir(dirname(absolutePath), { recursive: true });
  try {
    await writeFile(temporaryPath, data, { flag: "wx" });
    await rename(temporaryPath, absolutePath);
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => undefined);
    throw error;
  }
  return absolutePath;
}

export async function deleteFeedbackImageFiles(storagePaths: string[]) {
  await Promise.all(
    storagePaths.map((storagePath) =>
      rm(resolveFeedbackImagePath(storagePath), { force: true }),
    ),
  );
}
