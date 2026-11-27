/**
 * Client-side photo compression.
 *
 * WHY THIS EXISTS: the Supabase free tier gives you a 1 GB storage bucket.
 * Uncompressed phone photos are 3-5 MB each, so the bucket fills after
 * roughly 200-300 boys. Resizing to a 800px WebP lands around 80-120 KB,
 * which fits ~8,000 candidates in the same 1 GB.
 *
 * Stripping EXIF also matters: phone photos embed GPS coordinates, and this
 * app is explicitly about a specific campus. Location metadata must not be
 * published with a student's face.
 */

const MAX_DIMENSION = 800;
const WEBP_QUALITY = 0.82;

export interface CompressionResult {
  blob: Blob;
  width: number;
  height: number;
  originalBytes: number;
  compressedBytes: number;
  savedPercent: number;
}

/**
 * Downscale + re-encode an image file to WebP, capped at MAX_DIMENSION.
 * Re-encodes via canvas, which drops EXIF (including GPS) entirely.
 */
export async function compressCandidatePhoto(file: File): Promise<CompressionResult> {
  const originalBytes = file.size;

  if (!file.type.startsWith("image/")) {
    throw new Error("That file is not an image.");
  }

  const bitmap = await loadBitmap(file);
  const { width, height, drawWidth, drawHeight } = fitWithin(
    bitmap.width,
    bitmap.height,
    MAX_DIMENSION
  );

  const canvas = document.createElement("canvas");
  canvas.width = drawWidth;
  canvas.height = drawHeight;

  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not process that image.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap as CanvasImageSource, 0, 0, drawWidth, drawHeight);
  if ("close" in bitmap && typeof bitmap.close === "function") bitmap.close();

  const blob = await canvasToBlob(canvas);

  return {
    blob,
    width,
    height,
    originalBytes,
    compressedBytes: blob.size,
    savedPercent: originalBytes > 0 ? Math.round((1 - blob.size / originalBytes) * 100) : 0,
  };
}

function loadBitmap(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === "function") {
    return createImageBitmap(file);
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read that image."));
    };
    img.src = url;
  });
}

function fitWithin(w: number, h: number, max: number) {
  const scale = Math.min(1, max / Math.max(w, h));
  return {
    width: w,
    height: h,
    drawWidth: Math.max(1, Math.round(w * scale)),
    drawHeight: Math.max(1, Math.round(h * scale)),
  };
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("Image processing failed."));
          return;
        }
        resolve(blob);
      },
      // Safari <14 has no WebP encoder; fall back to JPEG there.
      supportsWebP() ? "image/webp" : "image/jpeg",
      WEBP_QUALITY
    );
  });
}

let webpSupport: boolean | null = null;
function supportsWebP(): boolean {
  if (webpSupport !== null) return webpSupport;
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  webpSupport = canvas.toDataURL("image/webp").startsWith("data:image/webp");
  return webpSupport;
}

/** Bucket path convention: one folder per candidate user id. */
export function candidatePhotoPath(userId: string, version: number): string {
  const safe = userId.replace(/[^a-zA-Z0-9_-]/g, "");
  return `candidates/${safe}/${version}.webp`;
}
