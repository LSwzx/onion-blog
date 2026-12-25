import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { HttpError, bytesToBase64, bytesToHex, sha256Hex } from "./http";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export type ImageFormat = "jpeg" | "png" | "webp" | "gif" | "svg";

const MIME_TO_FORMAT: Record<string, ImageFormat> = {
  "image/jpeg": "jpeg",
  "image/jpg": "jpeg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
};

const FORMAT_TO_MIME: Record<ImageFormat, string> = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
};

const FORMAT_TO_EXTENSION: Record<ImageFormat, string> = {
  jpeg: "jpg",
  png: "png",
  webp: "webp",
  gif: "gif",
  svg: "svg",
};

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) {
    return false;
  }
  return signature.every((value, index) => bytes[offset + index] === value);
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(start, start + length));
}

export function detectImageFormat(bytes: Uint8Array): ImageFormat | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
    return "jpeg";
  }
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return "png";
  }
  if (ascii(bytes, 0, 6) === "GIF87a" || ascii(bytes, 0, 6) === "GIF89a") {
    return "gif";
  }
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
    return "webp";
  }

  const head = new TextDecoder("utf-8").decode(bytes.subarray(0, Math.min(bytes.length, 4096)));
  const withoutBom = head.replace(/^\uFEFF/, "").trimStart();
  if (/^(?:<\?xml[\s\S]*?\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg(?:\s|>)/i.test(withoutBom)) {
    return "svg";
  }

  return null;
}

function assertRasterStructure(bytes: Uint8Array, format: "jpeg" | "png" | "webp" | "gif"): void {
  if (format === "jpeg") {
    if (bytes.length < 4 || bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) {
      throw new HttpError(422, "INVALID_IMAGE", "JPEG 文件不完整或结构无效");
    }
  } else if (format === "png") {
    if (bytes.length < 33 || ascii(bytes, 12, 4) !== "IHDR" || !BufferLike.includesIend(bytes)) {
      throw new HttpError(422, "INVALID_IMAGE", "PNG 文件不完整或结构无效");
    }
  } else if (format === "gif") {
    if (bytes.length < 14 || bytes[bytes.length - 1] !== 0x3b) {
      throw new HttpError(422, "INVALID_IMAGE", "GIF 文件不完整或结构无效");
    }
  } else if (format === "webp") {
    const declared = (bytes[4] ?? 0) | ((bytes[5] ?? 0) << 8) | ((bytes[6] ?? 0) << 16) | ((bytes[7] ?? 0) << 24);
    const chunkType = ascii(bytes, 12, 4);
    if (declared + 8 > bytes.length || !["VP8 ", "VP8L", "VP8X"].includes(chunkType)) {
      throw new HttpError(422, "INVALID_IMAGE", "WebP 文件不完整或结构无效");
    }
  }
}

// Kept as a tiny helper object so the PNG structure check stays readable in Workers.
const BufferLike = {
  includesIend(bytes: Uint8Array): boolean {
    for (let index = bytes.length - 4; index >= 8; index -= 1) {
      if (bytes[index] === 0x49 && bytes[index + 1] === 0x45 && bytes[index + 2] === 0x4e && bytes[index + 3] === 0x44) {
        return true;
      }
    }
    return false;
  },
};

const ALLOWED_SVG_TAGS = new Set([
  "svg",
  "g",
  "defs",
  "symbol",
  "use",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "text",
  "tspan",
  "title",
  "desc",
  "lineargradient",
  "radialgradient",
  "stop",
  "clippath",
]);

const ALLOWED_SVG_ATTRIBUTES = new Set(
  [
    "xmlns",
    "xmlns:xlink",
    "version",
    "id",
    "class",
    "lang",
    "viewBox",
    "width",
    "height",
    "x",
    "y",
    "x1",
    "y1",
    "x2",
    "y2",
    "cx",
    "cy",
    "r",
    "rx",
    "ry",
    "fx",
    "fy",
    "points",
    "d",
    "pathLength",
    "fill",
    "fill-opacity",
    "fill-rule",
    "stroke",
    "stroke-width",
    "stroke-linecap",
    "stroke-linejoin",
    "stroke-miterlimit",
    "stroke-dasharray",
    "stroke-dashoffset",
    "stroke-opacity",
    "opacity",
    "transform",
    "gradientUnits",
    "gradientTransform",
    "spreadMethod",
    "offset",
    "stop-color",
    "stop-opacity",
    "preserveAspectRatio",
    "clipPathUnits",
    "clip-path",
    "clip-rule",
    "text-anchor",
    "dominant-baseline",
    "dx",
    "dy",
    "rotate",
    "font-family",
    "font-size",
    "font-weight",
    "font-style",
    "letter-spacing",
    "color",
    "display",
    "visibility",
    "shape-rendering",
    "paint-order",
    "vector-effect",
    "href",
    "xlink:href",
  ].map((name) => name.toLowerCase()),
);

type XmlNode = any;

/**
 * Conservative allowlist sanitizer for upload-time SVG. Removes active
 * content, entities, foreignObject, external links, styles and event handler
 * attributes; returns canonical XML bytes. Client-side cleaning is optional
 * and is never trusted: this server-side pass is mandatory.
 */
export function sanitizeSvgText(input: string): { text: string; removedElements: number; removedAttributes: number } {
  const withoutBom = input.replace(/^\uFEFF/, "");
  if (/<!DOCTYPE|<!ENTITY/i.test(withoutBom)) {
    throw new HttpError(422, "UNSAFE_SVG", "SVG 不能包含 DOCTYPE 或实体声明");
  }

  let document: XmlNode;
  try {
    document = new DOMParser({
      onError: (_level: string, message: string) => {
        throw new Error(message);
      },
    }).parseFromString(withoutBom, "image/svg+xml");
  } catch {
    throw new HttpError(422, "INVALID_SVG", "SVG 不是有效的 XML 文档");
  }

  const root = document.documentElement as XmlNode | null;
  const rootName = String(root?.localName ?? root?.nodeName ?? "").toLowerCase();
  if (!root || rootName !== "svg") {
    throw new HttpError(422, "INVALID_SVG", "SVG 的根元素必须是 <svg>");
  }

  let removedElements = 0;
  let removedAttributes = 0;
  let nodeCount = 0;

  const isUnsafeValue = (value: string): boolean => {
    if (/(?:javascript|vbscript|data|file)\s*:/i.test(value) || /expression\s*\(/i.test(value)) {
      return true;
    }
    const urls = value.match(/url\s*\([^)]*\)/gi) ?? [];
    return urls.some((entry) => !/^url\(\s*#[-A-Za-z0-9_:.]+\s*\)$/i.test(entry));
  };

  const cleanAttributes = (element: XmlNode): void => {
    const attributes = Array.from(element.attributes ?? []) as XmlNode[];
    for (const attribute of attributes) {
      const name = String(attribute.name);
      const lower = name.toLowerCase();
      const value = String(attribute.value ?? "");
      let safe = ALLOWED_SVG_ATTRIBUTES.has(lower);

      if (lower === "href" || lower === "xlink:href") {
        safe = /^#[-A-Za-z0-9_:.]+$/.test(value);
      } else if (safe && isUnsafeValue(value)) {
        safe = false;
      }
      if (lower === "xmlns" && value !== "http://www.w3.org/2000/svg") {
        safe = false;
      }
      if (lower === "xmlns:xlink" && value !== "http://www.w3.org/1999/xlink") {
        safe = false;
      }

      if (!safe) {
        element.removeAttribute(attribute.name);
        removedAttributes += 1;
      }
    }
  };

  const walk = (node: XmlNode): void => {
    nodeCount += 1;
    if (nodeCount > 20_000) {
      throw new HttpError(422, "SVG_TOO_COMPLEX", "SVG 节点数量过多");
    }

    const children = Array.from(node.childNodes ?? []) as XmlNode[];
    for (const child of children) {
      if (child.nodeType === 1) {
        const tag = String(child.localName ?? child.tagName ?? "").toLowerCase();
        if (!ALLOWED_SVG_TAGS.has(tag)) {
          node.removeChild(child);
          removedElements += 1;
          continue;
        }
        cleanAttributes(child);
        walk(child);
      } else if (child.nodeType === 7 || child.nodeType === 8) {
        // Processing instruction / comment.
        node.removeChild(child);
      } else if (child.nodeType === 4) {
        // CDATA is unnecessary in uploaded SVGs; keep it only as plain text
        // when inside a text/title/desc element, otherwise drop it.
        const parentName = String(node.localName ?? node.nodeName ?? "").toLowerCase();
        if (!["text", "tspan", "title", "desc"].includes(parentName)) {
          node.removeChild(child);
        } else {
          node.removeChild(child);
          node.appendChild(document.createTextNode(String(child.data ?? "")));
        }
      }
    }
  };

  cleanAttributes(root);
  walk(root);
  const serialized = new XMLSerializer().serializeToString(root);
  if (!/<svg[\s>]/i.test(serialized)) {
    throw new HttpError(422, "INVALID_SVG", "SVG 清理后结果无效");
  }
  return { text: serialized, removedElements, removedAttributes };
}

export interface PreparedImage {
  bytes: Uint8Array;
  format: ImageFormat;
  mimeType: string;
  extension: string;
  sha256: string;
  originalBytes: number;
  storedBytes: number;
  sanitized?: { removedElements: number; removedAttributes: number };
}

export async function validateAndPrepareImage(input: {
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  originalBytes: number;
}): Promise<PreparedImage> {
  if (!Number.isInteger(input.originalBytes) || input.originalBytes < 1) {
    throw new HttpError(422, "INVALID_IMAGE_SIZE", "缺少有效的原图大小");
  }
  if (input.originalBytes > MAX_IMAGE_BYTES) {
    throw new HttpError(413, "IMAGE_TOO_LARGE", "单张图片不能超过 5 MB");
  }
  if (input.bytes.length === 0) {
    throw new HttpError(422, "INVALID_IMAGE", "上传内容为空");
  }
  if (input.bytes.length > MAX_IMAGE_BYTES) {
    throw new HttpError(413, "IMAGE_TOO_LARGE", "上传后的图片不能超过 5 MB");
  }

  const declared = MIME_TO_FORMAT[input.mimeType.toLowerCase()];
  if (!declared) {
    throw new HttpError(415, "UNSUPPORTED_IMAGE", "仅支持 JPG、PNG、WebP、GIF 和 SVG");
  }

  const detected = detectImageFormat(input.bytes);
  if (!detected) {
    throw new HttpError(415, "UNKNOWN_IMAGE", "文件内容不是受支持的图片格式");
  }
  if (detected !== declared) {
    throw new HttpError(415, "MIME_MISMATCH", "文件实际内容与声明的格式不一致");
  }

  let bytes = input.bytes;
  let sanitized: PreparedImage["sanitized"];
  if (detected === "svg") {
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw new HttpError(422, "INVALID_SVG", "SVG 必须使用有效的 UTF-8 文本");
    }
    const cleaned = sanitizeSvgText(text);
    bytes = new TextEncoder().encode(cleaned.text);
    sanitized = { removedElements: cleaned.removedElements, removedAttributes: cleaned.removedAttributes };
    if (bytes.length > MAX_IMAGE_BYTES) {
      throw new HttpError(413, "IMAGE_TOO_LARGE", "清理后的 SVG 超过 5 MB");
    }
  } else {
    assertRasterStructure(bytes, detected);
  }

  if (!input.fileName.trim()) {
    throw new HttpError(422, "INVALID_FILE_NAME", "文件名不能为空");
  }

  return {
    bytes,
    format: detected,
    mimeType: FORMAT_TO_MIME[detected],
    extension: FORMAT_TO_EXTENSION[detected],
    sha256: await sha256Hex(bytes),
    originalBytes: input.originalBytes,
    storedBytes: bytes.length,
    sanitized,
  };
}

export function imageUploadPath(image: PreparedImage, date = new Date()): {
  repositoryPath: string;
  url: string;
} {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const fileName = `${image.sha256.slice(0, 16)}.${image.extension}`;
  const relative = `uploads/${year}/${month}/${fileName}`;
  return {
    repositoryPath: `public/${relative}`,
    url: `/${relative}`,
  };
}

export { bytesToBase64, bytesToHex };
