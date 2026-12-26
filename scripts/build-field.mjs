import { createHash, webcrypto as crypto } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import qrcode from "qrcode-generator";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const site = JSON.parse(await fs.readFile(path.join(root, "config", "site.json"), "utf8"));
const base = site.base.endsWith("/") ? site.base : `${site.base}/`;
const target = new URL(`${base}terminal/`, site.url).toString();
const quiet = 4;
const qr = qrcode(0, "M");
qr.addData(target);
qr.make();
const modules = qr.getModuleCount();
const rawSize = modules + quiet * 2;
const size = rawSize % 2 === 0 ? rawSize : rawSize + 1;
const side = size / 2;
const pieces = [];

function isDark(row, column) {
  return row >= 0 && row < modules && column >= 0 && column < modules && qr.isDark(row, column);
}

for (let index = 0; index < 4; index += 1) {
  const originX = (index % 2) * side;
  const originY = Math.floor(index / 2) * side;
  const parts = [];
  for (let row = 0; row < modules; row += 1) {
    for (let column = 0; column < modules; column += 1) {
      if (!isDark(row, column)) continue;
      const x = column + quiet;
      const y = row + quiet;
      if (x < originX || x >= originX + side || y < originY || y >= originY + side) continue;
      parts.push(`M${x - originX} ${y - originY}h1v1h-1z`);
    }
  }
  pieces.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="${parts.join("")}"/></svg>`,
  );
}

const encoder = new TextEncoder();
function sha256(value) {
  return createHash("sha256").update(value).digest();
}
const salt = sha256("onion-blog.field.v1.salt").subarray(0, 16);
const iv = sha256("onion-blog.field.v1.iv").subarray(0, 12);
const password = await crypto.subtle.importKey(
  "raw",
  encoder.encode("onion-blog.field.v1"),
  "PBKDF2",
  false,
  ["deriveKey"],
);
const key = await crypto.subtle.deriveKey(
  { name: "PBKDF2", salt, iterations: 310000, hash: "SHA-256" },
  password,
  { name: "AES-GCM", length: 256 },
  false,
  ["encrypt"],
);
const ciphertext = await crypto.subtle.encrypt(
  { name: "AES-GCM", iv },
  key,
  encoder.encode(JSON.stringify({ v: 1, pieces })),
);
const record = {
  v: 1,
  kdf: { name: "PBKDF2", hash: "SHA-256", iterations: 310000, salt: Buffer.from(salt).toString("base64") },
  cipher: { name: "AES-GCM", iv: Buffer.from(iv).toString("base64"), tagBits: 128 },
  data: Buffer.from(new Uint8Array(ciphertext)).toString("base64"),
};
const outputDir = path.join(root, "src", "generated");
await fs.mkdir(outputDir, { recursive: true });
await fs.writeFile(path.join(outputDir, "field.json"), JSON.stringify(record) + "\n");
if (!process.argv.includes("--quiet")) {
  console.log(`field bundle: ${modules}x${modules} QR, ${side}x${side} per quadrant, ${target.length} URL chars`);
}
