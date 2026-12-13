// Client-side image compression for every upload path (Cloudinary direct
// uploads and the feedback multipart fallback). Policy:
//   - Always try a high-quality re-encode (quality starts at 0.90 and only
//     steps down when needed to fit maxBytes; longest edge capped at
//     maxDimension, default 2400px — still print-sharp) and keep the result
//     ONLY when it is smaller than the original, so storage shrinks without
//     ever making a file bigger or visibly worse.
//   - Small PNGs (screenshots/diagrams <= 1 MB) and animated GIFs pass
//     through untouched (lossless content / animation would be destroyed).
//   - EXIF orientation is baked in during decode (createImageBitmap
//     imageOrientation: "from-image") since canvas re-encode drops metadata.
// Typical phone photo 3–8 MB -> ~400–900 KB at q0.90/2400px (≈70–90% saved).

const DEFAULT_QUALITY_STEPS = [0.9, 0.85, 0.78, 0.68, 0.56];
const SMALL_PNG_MAX_BYTES = 1 * 1024 * 1024;

async function loadImage(file) {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      return createImageBitmap(file);
    }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("ไม่สามารถอ่านไฟล์รูปภาพได้"));
    };
    image.src = url;
  });
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("ไม่สามารถบีบอัดรูปภาพได้"));
          return;
        }
        resolve(blob);
      },
      type,
      quality,
    );
  });
}

function renameWithExtension(name, mimeType) {
  const base = (name || "image").replace(/\.[^.]+$/, "");
  const ext = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
  return `${base}.${ext}`;
}

export async function optimizeImageFile(
  file,
  {
    maxBytes = 2 * 1024 * 1024,
    maxDimension = 2400,
    outputType,
    quality = 0.9,
    alwaysResize = false,
  } = {},
) {
  if (!file || !file.type?.startsWith("image/")) {
    throw new Error("รองรับเฉพาะไฟล์รูปภาพ");
  }

  // Animated GIFs and small lossless PNGs: re-encoding destroys animation /
  // text sharpness, and they are already small — keep them byte-identical.
  if (file.type === "image/gif") {
    return file;
  }
  if (file.type === "image/png" && file.size <= SMALL_PNG_MAX_BYTES && !alwaysResize) {
    return file;
  }

  let bitmap;
  try {
    bitmap = await loadImage(file);
  } catch {
    // Undecodable here (exotic codec): keep the original when it already
    // fits the budget instead of blocking the upload entirely.
    if (file.size <= maxBytes) return file;
    throw new Error("ไม่สามารถอ่านไฟล์รูปภาพได้");
  }

  const srcWidth = bitmap.width;
  const srcHeight = bitmap.height;
  const needsScale = Math.max(srcWidth, srcHeight) > maxDimension;

  const targetType = outputType
    ?? (file.type === "image/png" && file.size <= SMALL_PNG_MAX_BYTES ? "image/png" : "image/jpeg");

  // Fast path: nothing to gain when the image is already within budget at
  // native size AND a re-encode at target quality would not shrink it;
  // we only know that after encoding, so small files still get one attempt
  // below unless the caller forced a resize or the type is kept lossless.
  const initialScale = Math.min(1, maxDimension / Math.max(srcWidth, srcHeight));
  let scale = initialScale;
  let bestBlob = null;

  try {
    for (let pass = 0; pass < 4 && !bestBlob; pass += 1) {
      const width = Math.max(1, Math.round(srcWidth * scale));
      const height = Math.max(1, Math.round(srcHeight * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) {
        throw new Error("เบราว์เซอร์ไม่รองรับการประมวลผลรูปภาพ");
      }
      if (targetType === "image/jpeg") {
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, width, height);
      }
      context.drawImage(bitmap, 0, 0, width, height);

      const qualities = targetType === "image/png"
        ? [undefined]
        : [quality, ...DEFAULT_QUALITY_STEPS.filter((q) => q < quality)];

      for (const candidateQuality of qualities) {
        const blob = await canvasToBlob(canvas, targetType, candidateQuality);
        if (!bestBlob || blob.size < bestBlob.size) bestBlob = blob;
        if (blob.size <= maxBytes) {
          bestBlob = blob;
          break;
        }
      }

      scale *= 0.75;
    }
  } finally {
    if (typeof bitmap.close === "function") bitmap.close();
  }

  // Keep the original when re-encoding did not actually shrink it (already
  // optimized files stay byte-identical); accept the encoded result only
  // when smaller — or when the original itself exceeds the byte budget.
  if (bestBlob && (bestBlob.size < file.size || file.size > maxBytes)) {
    if (bestBlob.size > maxBytes && file.size > maxBytes) {
      throw new Error("ไฟล์รูปภาพมีขนาดใหญ่เกินไปแม้หลังบีบอัดแล้ว กรุณาเลือกรูปที่เล็กลง");
    }
    return new File([bestBlob], renameWithExtension(file.name, bestBlob.type || targetType), {
      type: bestBlob.type || targetType,
    });
  }

  if (file.size > maxBytes) {
    throw new Error("ไฟล์รูปภาพมีขนาดใหญ่เกินไปแม้หลังบีบอัดแล้ว กรุณาเลือกรูปที่เล็กลง");
  }

  // Re-encode was not smaller (or produced nothing): original wins.
  void needsScale;
  return file;
}

export function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("อ่านไฟล์รูปไม่สำเร็จ"));
      }
    };
    reader.onerror = () => reject(new Error("อ่านไฟล์รูปไม่สำเร็จ กรุณาลองใหม่"));
    reader.readAsDataURL(file);
  });
}
