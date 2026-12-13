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
};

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
