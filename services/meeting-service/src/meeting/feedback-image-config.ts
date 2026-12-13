export const MAX_FEEDBACK_IMAGES = 5;
export const MAX_FEEDBACK_IMAGE_SIZE = 5 * 1024 * 1024;

export const FEEDBACK_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
] as const;

export const FEEDBACK_IMAGE_ACCEPT = FEEDBACK_IMAGE_MIME_TYPES.join(",");

export type FeedbackImageMimeType = (typeof FEEDBACK_IMAGE_MIME_TYPES)[number];

export type FeedbackImageMetadata = {
  id: string;
  fileName: string;
  mimeType: FeedbackImageMimeType;
  size: number;
};
