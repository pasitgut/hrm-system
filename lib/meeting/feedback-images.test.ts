import { randomUUID } from "node:crypto";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAX_FEEDBACK_IMAGE_SIZE } from "@/lib/meeting/feedback-image-config";
import {
  FeedbackImageError,
  prepareFeedbackImages,
} from "@/lib/meeting/feedback-images";
import {
  deleteFeedbackImageFiles,
  feedbackImageStoragePath,
  resolveFeedbackImagePath,
  writeFeedbackImageFile,
} from "@/lib/meeting/feedback-image-storage";

const pngSignature = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x00,
]);

function pngFile(name = "photo.png", bytes: ArrayBuffer = pngSignature.buffer) {
  return new File([bytes], name, { type: "image/png" });
}

describe("lib/meeting/feedback-images", () => {
  let uploadDir: string;
  let originalUploadDir: string | undefined;

  beforeEach(async () => {
    originalUploadDir = process.env.MEETING_UPLOAD_DIR;
    uploadDir = await mkdtemp(join(tmpdir(), "hrm-meeting-feedback-images-"));
    process.env.MEETING_UPLOAD_DIR = uploadDir;
  });

  afterEach(async () => {
    if (originalUploadDir === undefined) {
      delete process.env.MEETING_UPLOAD_DIR;
    } else {
      process.env.MEETING_UPLOAD_DIR = originalUploadDir;
    }
    await rm(uploadDir, { recursive: true, force: true });
  });

  it("feedback image validation accepts a PNG and returns safe metadata", async () => {
    const [image] = await prepareFeedbackImages([pngFile("folder/photo.png")]);
    expect(image.fileName).toBe("folder_photo.png");
    expect(image.mimeType).toBe("image/png");
    expect(image.size).toBe(pngSignature.byteLength);
    expect([...image.data]).toEqual([...pngSignature]);
  });

  it("feedback image validation rejects MIME spoofing and unsupported files", async () => {
    await expect(
      prepareFeedbackImages([
        new File([pngSignature.buffer], "photo.svg", { type: "image/svg+xml" }),
      ]),
    ).rejects.toThrow(FeedbackImageError);

    await expect(
      prepareFeedbackImages([
        new File([new TextEncoder().encode("<svg>").buffer], "photo.png", {
          type: "image/png",
        }),
      ]),
    ).rejects.toThrow(FeedbackImageError);
  });

  it("feedback image validation enforces per-image size and count limits", async () => {
    const large = new Uint8Array(MAX_FEEDBACK_IMAGE_SIZE + 1).buffer;
    await expect(
      prepareFeedbackImages([pngFile("large.png", large)]),
    ).rejects.toThrow(FeedbackImageError);

    await expect(
      prepareFeedbackImages(
        Array.from({ length: 6 }, (_, index) => pngFile(`photo-${index}.png`)),
      ),
    ).rejects.toThrow(FeedbackImageError);
  });

  it("feedback image storage uses a safe relative uploads path", () => {
    const storagePath = feedbackImageStoragePath(
      "a4cfb1a2-d96e-4a39-9f77-b420b7200001",
      "b3d4c5a6-4e3f-4b2a-8c1d-123456789abc",
      "image/png",
    );
    expect(storagePath).toBe(
      "feedback/a4cfb1a2-d96e-4a39-9f77-b420b7200001/b3d4c5a6-4e3f-4b2a-8c1d-123456789abc.png",
    );
    expect(resolveFeedbackImagePath(storagePath)).toBe(
      resolve(uploadDir, storagePath),
    );
    expect(() => resolveFeedbackImagePath("../../etc/passwd")).toThrow();

    delete process.env.MEETING_UPLOAD_DIR;
    expect(resolveFeedbackImagePath(storagePath)).toMatch(/uploads/);
  });

  it("feedback image files are written under uploads and can be removed", async () => {
    const feedbackId = randomUUID();
    const imageId = randomUUID();
    const storagePath = feedbackImageStoragePath(feedbackId, imageId, "image/png");

    const absolutePath = await writeFeedbackImageFile(storagePath, pngSignature);
    expect([...(await readFile(absolutePath))]).toEqual([...pngSignature]);

    await deleteFeedbackImageFiles([storagePath]);
    await expect(access(absolutePath)).rejects.toThrow();
  });
});
