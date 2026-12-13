// Phase 4 P4-04: feedback images move from local disk (`uploads/feedback`)
// to Cloudinary (scope "feedback" -> "hrm/feedback") via
// media-storage-service, so meeting-service stays stateless on serverless.
// `storage_path` now holds the Cloudinary URL for new uploads; legacy
// `feedback/<uuid>/<uuid>.<ext>` values still resolve to local files when
// MEDIA_STORAGE_SERVICE_URL is unset and for rollback reads.
import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { createMediaStorageClient } from "@hrm/service-clients";
import type { FeedbackImageMimeType } from "./feedback-image-config";

const extensionByMime: Record<FeedbackImageMimeType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

const mimeByExtension: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
};

export function feedbackImageStoragePath(
  feedbackId: string,
  imageId: string,
  mimeType: FeedbackImageMimeType,
) {
  return `feedback/${feedbackId}/${imageId}.${extensionByMime[mimeType]}`;
}

export function isRemoteFeedbackImage(storagePath: string): boolean {
  return /^https:\/\//i.test(storagePath);
}

function uploadRoot() {
  return resolve(process.env.MEETING_UPLOAD_DIR?.trim() || join(process.cwd(), "uploads"));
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

function getStorageClient() {
  const baseUrl = process.env.MEDIA_STORAGE_SERVICE_URL?.trim();
  if (!baseUrl) return null;
  return createMediaStorageClient({
    baseUrl,
    internalSecret: process.env.INTERNAL_SERVICE_SECRET?.trim(),
  });
}

// Writes one feedback image and returns the value to store in
// `customer_feedback_images.storage_path`: a Cloudinary URL when the storage
// service is configured, otherwise the legacy local path.
export async function writeFeedbackImageFile(
  storagePath: string,
  data: Uint8Array,
): Promise<string> {
  const storageClient = getStorageClient();
  if (storageClient) {
    const match = storagePath.match(/^feedback\/([^/]+)\/([^/]+)\.([a-z]+)$/i);
    const mimeType = match ? mimeByExtension[match[3].toLowerCase()] : undefined;
    const source = mimeType
      ? `data:${mimeType};base64,${Buffer.from(data).toString("base64")}`
      : `data:application/octet-stream;base64,${Buffer.from(data).toString("base64")}`;
    const uploaded = await storageClient.uploadCloudinary({
      source,
      scope: "feedback",
      ...(match ? { publicId: `${match[1]}/${match[2]}` } : {}),
      overwrite: true,
    });
    return uploaded.url;
  }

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
  return storagePath;
}

export async function deleteFeedbackImageFiles(storagePaths: string[]) {
  // Cloudinary objects are not deleted here (media-storage-service exposes no
  // delete endpoint yet); remote URLs are left in place and simply stop
  // being referenced. Legacy local files are removed as before.
  await Promise.all(
    storagePaths
      .filter((storagePath) => !isRemoteFeedbackImage(storagePath))
      .map((storagePath) => rm(resolveFeedbackImagePath(storagePath), { force: true })),
  );
}
