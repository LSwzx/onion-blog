import assert from "node:assert/strict";
import test from "node:test";
import { HttpError } from "../src/http";
import {
  detectImageFormat,
  imageUploadPath,
  sanitizeSvgText,
  validateAndPrepareImage,
} from "../src/images";

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const GIF_1X1 = Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64");

test("detectImageFormat recognises raster signatures and SVG prologs", () => {
  assert.equal(detectImageFormat(new Uint8Array(PNG_1X1)), "png");
  assert.equal(detectImageFormat(new Uint8Array(GIF_1X1)), "gif");
  assert.equal(detectImageFormat(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), "jpeg");
  assert.equal(
    detectImageFormat(new TextEncoder().encode('<?xml version="1.0"?>\n<!-- c -->\n<svg xmlns="http://www.w3.org/2000/svg"></svg>')),
    "svg",
  );
  assert.equal(detectImageFormat(new TextEncoder().encode("<html></html>")), null);
});

test("raster upload checks declared type, size and structure", async () => {
  const jpegMagic = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
  await assert.rejects(
    () =>
      validateAndPrepareImage({
        fileName: "fake.png",
        mimeType: "image/png",
        bytes: jpegMagic,
        originalBytes: jpegMagic.length,
      }),
    (error: unknown) => error instanceof HttpError && error.code === "MIME_MISMATCH",
  );

  await assert.rejects(
    () =>
      validateAndPrepareImage({
        fileName: "huge.png",
        mimeType: "image/png",
        bytes: new Uint8Array(PNG_1X1),
        originalBytes: 5 * 1024 * 1024 + 1,
      }),
    (error: unknown) => error instanceof HttpError && error.code === "IMAGE_TOO_LARGE",
  );

  await assert.rejects(
    () =>
      validateAndPrepareImage({
        fileName: "broken.png",
        mimeType: "image/png",
        bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 1]),
        originalBytes: 13,
      }),
    (error: unknown) => error instanceof HttpError && error.code === "INVALID_IMAGE",
  );

  const prepared = await validateAndPrepareImage({
    fileName: "one.png",
    mimeType: "image/png",
    bytes: new Uint8Array(PNG_1X1),
    originalBytes: PNG_1X1.length,
  });
  assert.equal(prepared.format, "png");
  assert.equal(prepared.storedBytes, PNG_1X1.length);
  assert.match(prepared.sha256, /^[0-9a-f]{64}$/);
  const destination = imageUploadPath(prepared, new Date("2026-12-05T00:00:00Z"));
  assert.equal(destination.url, `/uploads/2026/12/${prepared.sha256.slice(0, 16)}.png`);
  assert.equal(destination.repositoryPath, `public${destination.url}`);
});

test("SVG sanitizer removes active content, external references and handlers", () => {
  const dirty = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="20" height="20" onload="alert(1)">',
    "<script>alert(2)</script>",
    '<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">bad</div></foreignObject>',
    '<style>rect { fill: red }</style>',
    '<a href="https://evil.example"><text>link</text></a>',
    '<image href="https://evil.example/a.png" width="1" height="1"/>',
    '<defs><linearGradient id="g"><stop offset="0" stop-color="#ffffff"/></linearGradient></defs>',
    '<rect width="10" height="10" fill="url(#g)" onclick="alert(3)" style="fill:red"/>',
    '<use href="https://evil.example/x.svg#a"/>',
    '<use xlink:href="#safe"/>',
    '<text x="1" y="10">Hi &amp; bye</text>',
    "</svg>",
  ].join("");

  const cleaned = sanitizeSvgText(dirty);
  assert.ok(cleaned.removedElements >= 5);
  assert.ok(cleaned.removedAttributes >= 2);
  assert.match(cleaned.text, /^<svg[\s>]/);
  assert.match(cleaned.text, /<rect[^>]+fill="url\(#g\)"/);
  assert.match(cleaned.text, /<use[^>]+href="#safe"/);
  assert.match(cleaned.text, /Hi &amp; bye/);
  for (const forbidden of [
    "<script",
    "onload",
    "onclick",
    "foreignObject",
    "<a ",
    "<image",
    "<style",
    "evil.example",
    "javascript:",
    "style=",
  ]) {
    assert.equal(cleaned.text.toLowerCase().includes(forbidden.toLowerCase()), false, `still contains ${forbidden}`);
  }

  assert.throws(
    () => sanitizeSvgText('<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg">&xxe;</svg>'),
    (error: unknown) => error instanceof HttpError && error.code === "UNSAFE_SVG",
  );
  assert.throws(
    () => sanitizeSvgText("<svg><rect></svg>"),
    (error: unknown) => error instanceof HttpError && error.code === "INVALID_SVG",
  );
});

test("SVG upload is re-serialized and does not retain the original bytes", async () => {
  const dirty = '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script><rect width="2" height="2" fill="#0c7355"/></svg>';
  const bytes = new TextEncoder().encode(dirty);
  const prepared = await validateAndPrepareImage({
    fileName: "safe.svg",
    mimeType: "image/svg+xml",
    bytes,
    originalBytes: bytes.length,
  });
  const output = new TextDecoder().decode(prepared.bytes);
  assert.equal(prepared.format, "svg");
  assert.equal(output.includes("<script"), false);
  assert.equal(output.includes("onload"), false);
  assert.equal(output.includes("<rect"), true);
  assert.ok(prepared.sanitized);
  assert.ok(prepared.sanitized.removedElements >= 1);
  assert.ok(prepared.sanitized.removedAttributes >= 1);
});
