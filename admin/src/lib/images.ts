export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_DIMENSION = 2400;
const WEBP_QUALITY = 0.82;

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
};

const EXTENSION_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
};

export interface OptimizedImage {
  bytes: Uint8Array;
  fileName: string;
  mimeType: string;
  originalBytes: number;
  storedCandidateBytes: number;
  note: string;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function extensionOf(name: string): string {
  return name.split(".").pop()?.toLowerCase() ?? "";
}

function baseNameWithoutExtension(name: string): string {
  return name.replace(/\.[^.]+$/, "") || "image";
}

function isAnimatedWebp(bytes: Uint8Array): boolean {
  if (bytes.length < 21) {
    return false;
  }
  const ascii = (start: number, length: number) => String.fromCharCode(...bytes.subarray(start, start + length));
  return ascii(12, 4) === "VP8X" && ((bytes[20] ?? 0) & 0x02) !== 0;
}

async function canvasToWebp(bitmap: ImageBitmap): Promise<Blob | null> {
  const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) {
      return null;
    }
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, width, height);
    return canvas.convertToBlob({ type: "image/webp", quality: WEBP_QUALITY });
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    return null;
  }
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, width, height);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/webp", WEBP_QUALITY));
}

/**
 * Browser-side best-effort optimization. The original File is never deleted
 * or replaced by this function; on any optimization failure we fall back to
 * the original bytes so the user can retry or download it. The server still
 * validates signatures and size independently.
 */
export async function optimizeImage(file: File): Promise<OptimizedImage> {
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error("单张图片不能超过 5 MB");
  }
  const originalBytes = file.size;
  const original = new Uint8Array(await file.arrayBuffer());
  const extension = extensionOf(file.name);
  const mimeType = (file.type || MIME_BY_EXTENSION[extension] || "").toLowerCase();
  if (!MIME_BY_EXTENSION[extension] && !Object.values(EXTENSION_BY_MIME).includes(mimeType)) {
    throw new Error("仅支持 JPG、PNG、WebP、GIF 和 SVG 图片");
  }
  if (mimeType === "image/svg+xml" || extension === "svg") {
    return {
      bytes: original,
      fileName: file.name,
      mimeType: "image/svg+xml",
      originalBytes,
      storedCandidateBytes: originalBytes,
      note: "SVG 将在服务端按允许列表清理；浏览器不做有损转换。",
    };
  }
  if (mimeType === "image/gif" || extension === "gif") {
    return {
      bytes: original,
      fileName: file.name,
      mimeType: "image/gif",
      originalBytes,
      storedCandidateBytes: originalBytes,
      note: "GIF 保留全部动画帧，不转换为静态图，也不做有损重编码。",
    };
  }
  if (mimeType === "image/webp" && isAnimatedWebp(original)) {
    return {
      bytes: original,
      fileName: file.name,
      mimeType: "image/webp",
      originalBytes,
      storedCandidateBytes: originalBytes,
      note: "动画 WebP 保留动画，不做重新编码。",
    };
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const optimized = await canvasToWebp(bitmap);
    if (optimized && optimized.size > 0 && optimized.size < originalBytes) {
      const bytes = new Uint8Array(await optimized.arrayBuffer());
      return {
        bytes,
        fileName: `${baseNameWithoutExtension(file.name)}.webp`,
        mimeType: "image/webp",
        originalBytes,
        storedCandidateBytes: bytes.length,
        note: `已压缩并转为 WebP（最长边不超过 ${MAX_DIMENSION}px）。原图只留在浏览器内存，未上传。`,
      };
    }
    return {
      bytes: original,
      fileName: file.name,
      mimeType: MIME_BY_EXTENSION[extension] ?? mimeType,
      originalBytes,
      storedCandidateBytes: originalBytes,
      note: "优化后的体积没有更小，上传原始内容。",
    };
  } catch {
    return {
      bytes: original,
      fileName: file.name,
      mimeType: MIME_BY_EXTENSION[extension] ?? mimeType,
      originalBytes,
      storedCandidateBytes: originalBytes,
      note: "浏览器无法优化这张图片，将上传原始内容，由服务端校验。",
    };
  } finally {
    bitmap?.close();
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes)) {
    return "—";
  }
  const sign = bytes < 0 ? "-" : "";
  const absolute = Math.abs(bytes);
  if (absolute < 1024) {
    return `${sign}${absolute} B`;
  }
  if (absolute < 1024 * 1024) {
    return `${sign}${(absolute / 1024).toFixed(1)} KB`;
  }
  return `${sign}${(absolute / (1024 * 1024)).toFixed(2)} MB`;
}
