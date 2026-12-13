// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { optimizeImageFile } from "./optimize-image";

// Minimal canvas/createImageBitmap stubs: encoded size is driven by the
// quality argument so tests can simulate "re-encode shrinks" vs "doesn't".
function installStubs(encodedSizeByQuality: (quality: number | undefined) => number) {
  vi.stubGlobal("createImageBitmap", async () => ({
    width: 4000,
    height: 3000,
    close() {},
  }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    fillRect() {},
    drawImage() {},
  } as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (
    this: HTMLCanvasElement,
    callback: BlobCallback,
    type?: string,
    quality?: number,
  ) {
    const size = encodedSizeByQuality(quality);
    callback(new Blob([new Uint8Array(size)], { type: type ?? "image/jpeg" }));
  });
}

function makeFile(name: string, type: string, size: number) {
  return new File([new Uint8Array(size)], name, { type });
}

describe("optimizeImageFile compression policy", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("compresses a large photo below the byte budget at high quality first", async () => {
    installStubs((q) => (q !== undefined && q >= 0.9 ? 800_000 : 400_000));
    const file = makeFile("phone.jpg", "image/jpeg", 6 * 1024 * 1024);
    const out = await optimizeImageFile(file);
    expect(out.size).toBe(800_000);
    expect(out.size).toBeLessThan(file.size);
    expect(out.type).toBe("image/jpeg");
  });

  it("keeps the original when re-encoding would not shrink it", async () => {
    installStubs(() => 300_000);
    const file = makeFile("small.jpg", "image/jpeg", 200_000);
    const out = await optimizeImageFile(file);
    expect(out).toBe(file);
  });

  it("passes small PNGs through untouched (lossless diagrams/screenshots)", async () => {
    installStubs(() => 100_000);
    const file = makeFile("diagram.png", "image/png", 500_000);
    const out = await optimizeImageFile(file);
    expect(out).toBe(file);
  });

  it("passes animated GIFs through untouched", async () => {
    installStubs(() => 100_000);
    const file = makeFile("anim.gif", "image/gif", 900_000);
    expect(await optimizeImageFile(file)).toBe(file);
  });

  it("throws when even the smallest encode exceeds the byte budget", async () => {
    installStubs(() => 5 * 1024 * 1024);
    const file = makeFile("huge.jpg", "image/jpeg", 6 * 1024 * 1024);
    await expect(optimizeImageFile(file)).rejects.toThrow("เกินไปแม้หลังบีบอัด");
  });
});
