import { webcrypto as crypto } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const secrets = path.join(root, "secrets");
const output = path.join(root, "public", "data");
const encoder = new TextEncoder();
const ITERATIONS = 310_000;
const quiet = process.argv.includes("--quiet");

const morse = {
  A: ".-", B: "-...", C: "-.-.", D: "-..", E: ".", F: "..-.", G: "--.", H: "....",
  I: "..", J: ".---", K: "-.-", L: ".-..", M: "--", N: "-.", O: "---", P: ".--.",
  Q: "--.-", R: ".-.", S: "...", T: "-", U: "..-", V: "...-", W: ".--", X: "-..-",
  Y: "-.--", Z: "--..",
};

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function b64(bytes) {
  return Buffer.from(bytes).toString("base64");
}

async function readJson(name) {
  return JSON.parse(await fs.readFile(path.join(secrets, name), "utf8"));
}

async function encryptRecord(value, secret) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const password = await crypto.subtle.importKey("raw", encoder.encode(secret), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" },
    password,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"],
  );
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(JSON.stringify(value)));
  return {
    v: 1,
    kdf: { name: "PBKDF2", hash: "SHA-256", iterations: ITERATIONS, salt: b64(salt) },
    cipher: { name: "AES-GCM", iv: b64(iv), tagBits: 128 },
    data: b64(new Uint8Array(ciphertext)),
  };
}

function vigenereEncrypt(plainText, keyText) {
  const plain = plainText.toUpperCase().replace(/[^A-Z]/g, "");
  const key = keyText.toUpperCase().replace(/[^A-Z]/g, "");
  assert(plain.length > 0 && key.length > 0, "classical cipher input is empty");
  let result = "";
  let keyIndex = 0;
  for (const char of plainText.toUpperCase()) {
    if (char < "A" || char > "Z") {
      result += char;
      continue;
    }
    const shift = key.charCodeAt(keyIndex % key.length) - 65;
    result += String.fromCharCode(((char.charCodeAt(0) - 65 + shift) % 26) + 65);
    keyIndex += 1;
  }
  return result;
}

function vigenereDecrypt(cipherText, keyText) {
  const key = keyText.toUpperCase().replace(/[^A-Z]/g, "");
  let result = "";
  let keyIndex = 0;
  for (const char of cipherText.toUpperCase()) {
    if (char < "A" || char > "Z") {
      result += char;
      continue;
    }
    const shift = key.charCodeAt(keyIndex % key.length) - 65;
    result += String.fromCharCode(((char.charCodeAt(0) - 65 - shift + 26) % 26) + 65);
    keyIndex += 1;
  }
  return result;
}

function splitParagraphs(text) {
  return text.trim().split(/\n\s*\n/).map((paragraph) => paragraph.trim()).filter(Boolean);
}

const answers = await readJson("answers.json");
const logs = await readJson("logs.json");
const speakers = await readJson("poem_speakers.json");
const meta = await readJson("poem_meta.json");
const english = splitParagraphs(await fs.readFile(path.join(secrets, "poem_en.txt"), "utf8"));
const chinese = splitParagraphs(await fs.readFile(path.join(secrets, "poem_zh.txt"), "utf8"));

assert(typeof answers.unlock === "string" && answers.unlock.length > 0, "unlock text is missing");
assert(typeof answers.final === "string" && /^[A-Za-z]+$/.test(answers.final), "final word must contain only A-Z");
assert(Array.isArray(answers.hiddenWords) && answers.hiddenWords.length === 3, "three hidden words are required");
assert(answers.hiddenWords.every((word) => /^[A-Za-z]+$/.test(word)), "hidden words must contain only A-Z");
assert(Array.isArray(logs.entries) && logs.entries.length === 3, "three log entries are required");
assert(logs.entries.map((entry) => entry.id).join(",") === "1,7,12", "log entries must be ordered 1,7,12");

for (let index = 0; index < logs.entries.length; index += 1) {
  const word = answers.hiddenWords[index];
  const found = logs.entries[index].text.toLowerCase().split(word.toLowerCase()).length - 1;
  assert(found === 1, "each log entry must naturally contain its hidden word exactly once");
}

const keyText = answers.hiddenWords.join("");
const challengeCiphertext = vigenereEncrypt(answers.final, keyText);
assert(vigenereDecrypt(challengeCiphertext, keyText) === answers.final.toUpperCase(), "classical cipher round-trip failed");

assert(english.length === chinese.length, "English and Chinese paragraph counts do not match");
assert(speakers.length === english.length, "speaker list and paragraph counts do not match");
assert(english.length > 0, "poem source is empty");
assert(meta && typeof meta.source === "string" && typeof meta.licenseUrl === "string", "poem attribution metadata is missing");

const logPayload = {
  v: 1,
  entries: logs.entries.map((entry) => ({ id: String(entry.id), text: entry.text })),
  challenge: {
    id: "???",
    ciphertext: challengeCiphertext,
    note: logs.challengeNote ?? "key: 1 · 7 · 12",
  },
};

const stagePayload = {
  v: 1,
  pairs: english.map((en, index) => ({ en, zh: chinese[index], speaker: speakers[index] === 0 ? 0 : 1 })),
  meta: {
    originalAuthor: meta.originalAuthor,
    translationSource: meta.translationSource,
    sourceLabel: meta.sourceLabel,
    licenseLabel: meta.licenseLabel,
    source: meta.source,
    revision: meta.revision,
    license: meta.license,
    licenseUrl: meta.licenseUrl,
  },
};

const signalPayload = {
  v: 1,
  encoding: "binary-morse/v1",
  unitMs: 180,
  intraGapUnits: 1,
  letterGapUnits: 3,
  loopGapUnits: 7,
  groups: [...answers.unlock.toUpperCase()].map((letter) => {
    const code = morse[letter];
    assert(code, `no Morse mapping for ${letter}`);
    return [...code].map((part) => (part === "." ? "0" : "1")).join("");
  }),
};

await fs.mkdir(output, { recursive: true });
await fs.writeFile(path.join(output, "record-a.json"), JSON.stringify(await encryptRecord(logPayload, answers.unlock)) + "\n");
await fs.writeFile(path.join(output, "record-b.json"), JSON.stringify(await encryptRecord(stagePayload, answers.final)) + "\n");
await fs.writeFile(path.join(output, "signal.json"), JSON.stringify(signalPayload, null, 2) + "\n");

if (!quiet) {
  console.log(`record-a: ${logPayload.entries.length} entries, ${challengeCiphertext.length} challenge chars`);
  console.log(`record-b: ${stagePayload.pairs.length} bilingual paragraphs`);
  console.log(`signal: ${signalPayload.groups.length} binary Morse groups`);
}
