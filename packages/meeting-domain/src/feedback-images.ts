import {
  FEEDBACK_IMAGE_MIME_TYPES,
  MAX_FEEDBACK_IMAGE_SIZE,
  MAX_FEEDBACK_IMAGES,
} from "./feedback-image-config";

export class FeedbackImageError extends Error {}

export type PreparedFeedbackImage = {
  fileName: string;
  mimeType: (typeof FEEDBACK_IMAGE_MIME_TYPES)[number];
  size: number;
  data: Uint8Array;
  // Direct-to-Cloudinary uploads: when set, the image binary lives at this
  // URL already and the server must store it verbatim instead of writing
  // `data` through the storage layer (bypasses serverless body limits).
  url?: string;
};

const MIME_BY_EXTENSION: Record<string, (typeof FEEDBACK_IMAGE_MIME_TYPES)[number]> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
};

// Validates a client-supplied direct-upload URL. Only Cloudinary delivery
// URLs are accepted, so genus of origin is constrained to our own media
// account paths; mime/size still come from the verified signature flow.
export function remoteFeedbackImage(
  value: unknown,
): PreparedFeedbackImage {
  if (!value || typeof value !== "object") {
    throw new FeedbackImageError("ข้อมูลรูปภาพไม่ถูกต้อง");
  }
  const candidate = value as Record<string, unknown>;
  const url = typeof candidate.url === "string" ? candidate.url : "";
  const fileName = typeof candidate.fileName === "string" ? candidate.fileName : "";
  const mimeType = typeof candidate.mimeType === "string" ? candidate.mimeType : "";
  const size = typeof candidate.size === "number" ? candidate.size : 0;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new FeedbackImageError("URL รูปภาพไม่ถูกต้อง");
  }
  if (
    parsed.protocol !== "https:"
    || !/(^|\.)res\.cloudinary\.com$/i.test(parsed.hostname)
  ) {
    throw new FeedbackImageError("URL รูปภาพต้องมาจาก Cloudinary เท่านั้น");
  }
  const extension = parsed.pathname.split(".").pop()?.toLowerCase() ?? "";
  const expectedMime = MIME_BY_EXTENSION[extension];
  if (!expectedMime || mimeType !== expectedMime) {
    throw new FeedbackImageError("ชนิดไฟล์รูปภาพไม่รองรับ");
  }
  if (!Number.isFinite(size) || size <= 0 || size > MAX_FEEDBACK_IMAGE_SIZE) {
    throw new FeedbackImageError(`รูปภาพมีขนาดเกิน ${Math.round(MAX_FEEDBACK_IMAGE_SIZE / (1024 * 1024))} MB`);
  }
  return {
    fileName: fileName.replace(/[<>"']/g, "_").slice(0, 180) || "image",
    mimeType: expectedMime,
    size,
    data: new Uint8Array(0),
    url,
  };
}

export function parseRemoteFeedbackImages(value: unknown): PreparedFeedbackImage[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new FeedbackImageError("ข้อมูลรูปภาพไม่ถูกต้อง");
  if (value.length > MAX_FEEDBACK_IMAGES) {
    throw new FeedbackImageError(`แนบรูปภาพได้ไม่เกิน ${MAX_FEEDBACK_IMAGES} รูป`);
  }
  return value.map((item) => remoteFeedbackImage(item));
}

function detectImageMime(
  data: Uint8Array,
): (typeof FEEDBACK_IMAGE_MIME_TYPES)[number] | null {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff)
    return "image/jpeg";

  if (
    data.length >= 8 &&
    data[0] === 0x89 &&
    data[1] === 0x50 &&
    data[2] === 0x4e &&
    data[3] === 0x47 &&
    data[4] === 0x0d &&
    data[5] === 0x0a &&
    data[6] === 0x1a &&
    data[7] === 0x0a
  )
    return "image/png";

  const ascii = (start: number, end: number) =>
    String.fromCharCode(...data.slice(start, end));

  if (data.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP")
    return "image/webp";

  if (data.length >= 6 && ["GIF87a", "GIF89a"].includes(ascii(0, 6)))
    return "image/gif";

  if (
    data.length >= 16 &&
    ascii(4, 8) === "ftyp" &&
    /avif|avis/.test(ascii(8, Math.min(data.length, 64)))
  )
    return "image/avif";

  return null;
}

export async function prepareFeedbackImages(
  files: File[],
): Promise<PreparedFeedbackImage[]> {
  if (files.length > MAX_FEEDBACK_IMAGES)
    throw new FeedbackImageError(`แนบรูปภาพได้ไม่เกิน ${MAX_FEEDBACK_IMAGES} รูป`);

  const prepared: PreparedFeedbackImage[] = [];
  for (const file of files) {
    if (file.size <= 0)
      throw new FeedbackImageError(`ไฟล์ ${file.name} ไม่มีข้อมูล`);
    if (file.size > MAX_FEEDBACK_IMAGE_SIZE)
      throw new FeedbackImageError(`รูป ${file.name} มีขนาดเกิน 5 MB`);

    const data = new Uint8Array(await file.arrayBuffer());
    const mimeType = detectImageMime(data);
    if (!mimeType || (file.type && file.type !== mimeType))
      throw new FeedbackImageError(
        `ไฟล์ ${file.name} ไม่ใช่รูป JPG, PNG, WebP, GIF หรือ AVIF ที่รองรับ`,
      );

    prepared.push({
      fileName: file.name.replace(/[\u0000-\u001f\u007f/\\]/g, "_").slice(0, 180) || "image",
      mimeType,
      size: file.size,
      data,
    });
  }

  return prepared;
}
