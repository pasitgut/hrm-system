import { describe, expect, it } from "bun:test";
import {
  parseRemoteFeedbackImages,
  remoteFeedbackImage,
} from "../src/feedback-images";

const valid = {
  url: "https://res.cloudinary.com/demo/image/upload/hrm/feedback/fb-1/img-1.jpg",
  fileName: "photo.jpg",
  mimeType: "image/jpeg",
  size: 120_000,
};

describe("remote feedback images (direct Cloudinary upload)", () => {
  it("accepts a Cloudinary delivery URL with matching mime/size", () => {
    const image = remoteFeedbackImage(valid);
    expect(image.url).toBe(valid.url);
    expect(image.mimeType).toBe("image/jpeg");
    expect(image.data.byteLength).toBe(0);
  });

  it("rejects non-Cloudinary hosts and http URLs", () => {
    expect(() => remoteFeedbackImage({ ...valid, url: "https://evil.example.com/x.jpg" })).toThrow("Cloudinary");
    expect(() => remoteFeedbackImage({ ...valid, url: "http://res.cloudinary.com/demo/x.jpg" })).toThrow();
  });

  it("rejects mismatched mime types and oversized claims", () => {
    expect(() => remoteFeedbackImage({ ...valid, mimeType: "image/png" })).toThrow();
    expect(() => remoteFeedbackImage({ ...valid, size: 6 * 1024 * 1024 })).toThrow();
    expect(() => remoteFeedbackImage({ ...valid, size: 0 })).toThrow();
  });

  it("parses arrays and enforces the image count cap", () => {
    expect(parseRemoteFeedbackImages([valid])).toHaveLength(1);
    expect(parseRemoteFeedbackImages(undefined)).toEqual([]);
    expect(() => parseRemoteFeedbackImages(Array(6).fill(valid))).toThrow("ไม่เกิน 5 รูป");
  });
});
